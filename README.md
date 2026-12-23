# Mathwave-SI

Mathwave seeks to make math accessible to students across the nation. It lets students speak math, turning their voice into beautiful equations, geometry diagrams, and graphs using SI. We learned from past articles demonstrating each of these individual capabilities, but they often involved slow, unreliable, and/or proprietary solutions. Mathwave is the first platform to integrate all three of these capabilities into a robust and reliable production system.
With an estimated 12.4 million American K-12 students with handwriting difficulties, Mathwave prevents handwriting from stopping them from doing math (Takahata et al., 2025; United States Census Bureau, 2025).

For our web app, we learned to use the full-duplex audio model GPT-Live-1.2, which then delegates to GPT-6 Luna to convert the student’s dictation into math commands in Mathwave’s domain-specific language (DSL). Our cloud voice agent achieved 88.9% accuracy in its DSL outputs based on synthetic student math dictation, with a median response time of just 5.95 seconds. We learned about agent tool use and the importance of putting complex logic into deterministic code to improve reliability as our initial system without the DSL was unreliable and slow.

We developed a local desktop app that runs and stores data on the student’s device without needing the internet, so Mathwave does not need to transfer any of their data to any third parties.

For our desktop app, we learned how to LoRA fine-tune local audio and language models to improve their reliability in math dictation and following our DSL. By creating a 628 sample, 51.1 minute math dictation dataset, we learned how to generate audio datasets and process them using NumPy and SciPy. We used synthetic data rather than real student recordings or math-worksheet transcripts to protect minors’ data.

You can view the deployed app here: https://mathwave.app/
