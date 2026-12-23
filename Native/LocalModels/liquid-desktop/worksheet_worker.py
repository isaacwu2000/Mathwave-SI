"""Offline Mathwave Desktop model runner. One pinned Liquid model, no fallback."""
import hashlib
import importlib.metadata as im
import json
import os
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
PIN = json.loads((HERE / "identity.json").read_bytes())

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def emit(x):
    print(json.dumps(x, ensure_ascii=False, allow_nan=False), flush=True)

def load_candidate():
    def require(ok, label):
        if not ok:
            raise ValueError(label)
    require(sys.version_info[:3] == (3, 12, 12), "unexpected Python build")
    for relative, expected in PIN["files"].items():
        require(digest(HERE / "Base" / relative) == expected, relative)
    for name, expected in PIN["versions"].items():
        require(im.version(name) == expected, name)
    a = HERE / "adapter.safetensors"
    require(digest(a) == PIN["adapter_sha256"], "adapter hash")
    import mlx.core as mx
    from mlx.utils import tree_flatten
    from mlx_vlm.utils import load_model
    from mlx_lm.tuner.lora import LoRALinear
    from transformers import AutoTokenizer
    mx.set_cache_limit(128 * 1024 ** 2)
    model = load_model(HERE / "Base", trust_remote_code=False).language_model
    tok = AutoTokenizer.from_pretrained(HERE / "Base", trust_remote_code=False, local_files_only=True)
    model.freeze()
    for layer in [l.self_attn for l in model.layers[-8:] if hasattr(l, "self_attn")]:
        for name in ("q_proj", "v_proj"):
            setattr(layer, name, LoRALinear.from_base(getattr(layer, name), r=8, scale=16., dropout=0.))
    expected = mx.load(str(a))
    target = dict(tree_flatten(model.trainable_parameters()))
    require(expected and expected.keys() == target.keys(), "adapter layout")
    require(all(k.endswith(("lora_a", "lora_b")) and v.shape == target[k].shape for k, v in expected.items()), "adapter tensor shape")
    require(any(bool(mx.any(target[k] != val).item()) for k, val in expected.items()), "adapter is not initial weights")
    model.load_weights(list(expected.items()), strict=False)
    resident = dict(tree_flatten(model.trainable_parameters()))
    require(resident.keys() == expected.keys(), "resident layout")
    require(all(resident[k].dtype == v.dtype and bool(mx.all(resident[k] == v).item()) for k, v in expected.items()), "resident tensor values")
    model.eval()
    require(hashlib.sha256(tok.chat_template.encode()).hexdigest() == PIN["files"]["chat_template.jinja"], "effective chat template")
    return mx, model, tok, dict(event="candidate_loaded", selected_step=PIN["selected_step"],
                               base_revision=PIN["revision"], adapter_sha256=PIN["adapter_sha256"],
                               resident_tensor_count=len(resident))

def generate(mx, model, tok, messages):
    if not isinstance(messages, list) or not messages or messages[0].get("role") != "system":
        raise ValueError("system-first role messages required")
    if messages[-1].get("role") != "user":
        raise ValueError("last message must be user input, not a gold answer")
    ids = tok.apply_chat_template(messages, tokenize=True, return_dict=False,
                                  add_generation_prompt=True, enable_thinking=False)
    if len(ids) > 7680:
        raise ValueError("input token cap exceeded")
    end = {tok.eos_token_id, tok.convert_tokens_to_ids("<|im_end|>")}
    x = mx.array([ids]); cache = model.make_cache(); decoded = []
    started = time.perf_counter_ns(); first_ns = None
    for _ in range(512):
        h = model.model(x, cache=cache)[:, -1:, :]
        logits = model.model.embed_tokens.as_linear(h) if model.config.tie_word_embeddings else model.lm_head(h)
        y = int(mx.argmax(logits[:, -1, :], axis=-1).item())
        if first_ns is None:
            first_ns = time.perf_counter_ns() - started
        if y in end:
            break
        decoded.append(y)
        x = mx.array([[y]])
    else:
        raise ValueError("reached output token limit")
    reply = json.loads(tok.decode(decoded, skip_special_tokens=True).strip())
    if not isinstance(reply, dict):
        raise ValueError("candidate output is not an object")
    if "calls" not in reply and "answer" not in reply:
        reply = {"answer": reply}
    return dict(response=reply, first_token_ns=first_ns, elapsed_ns=time.perf_counter_ns()-started,
                input_tokens=len(ids), output_tokens=len(decoded))

if __name__ == "__main__":
    mx, model, tok, receipt = load_candidate()
    emit(receipt)
    if sys.argv[1:] == ["--identity-only"]:
        raise SystemExit(0)
    if sys.argv[1:]:
        raise SystemExit("unsupported mode")
    for line in sys.stdin.buffer:
        if len(line) > 1048576:
            raise SystemExit("oversized frame")
        msg = json.loads(line)
        try:
            emit(dict(id=msg["id"], **generate(mx, model, tok, msg["messages"])))
        except Exception as exc:
            emit(dict(id=msg.get("id"), error=type(exc).__name__))
