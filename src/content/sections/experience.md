---
title: Experience
lead: "Integrations, data pipelines and medical imaging."
# A tool spelled as in skills.md also shows there
jobs:
  - role: Junior Full Stack Developer
    company: Operto Guest Technologies
    short: Operto
    place: Vancouver, BC
    when: Jan 2025 – Sep 2025
    did: "I connected the core property management platform with other property management (PMS) and hospitality systems, for enterprise customers."
    numbers:
      - { value: "$24,000", what: "yearly recurring revenue protected" }
      - { value: "70%", what: "less time to set up an account" }
      - { value: "30%", what: "more data through the pipeline" }
    results:
      - { name: Reservation imports, text: "Shipped Java/REST microservices for new PMS platforms. They publish Kafka and RabbitMQ events, with retries, failure handling and protection against duplicates." }
      - { name: Production fix, text: "Traced a PostgreSQL defect that blocked access codes through CloudWatch and Papertrail logs, and restored same-day reservations." }
      - { name: Data pipeline, text: "Built an S3-to-warehouse ETL pipeline in Python and Prefect that also uses 25% less memory, and automated account onboarding." }
      - { name: Inventory imports, text: "Built and maintained the C# and .NET integrations that automate them." }
      - { name: Working with people, text: "Solved integration blockers with property managers and other non-technical stakeholders." }
      - { name: Quality, text: "Wrote tests and documentation for new integrations, and reviewed 30+ pull requests across 7 engineers." }
    tools: [Java, "C#", .NET, Python, REST APIs, Kafka, RabbitMQ, Prefect, ETL pipelines, PostgreSQL, "AWS (S3, CloudWatch)"]
  - role: Software Engineer
    company: Voronoi Health Analytics
    short: Voronoi
    place: Vancouver, BC
    when: May 2022 – Apr 2023
    did: "I developed a cross-platform desktop app that clinicians use to analyze medical images."
    numbers:
      - { value: "40%", what: "faster image analysis for clinicians" }
      - { value: "95%", what: "automated test coverage" }
    results:
      - { name: Desktop app, text: "Built the interface in Electron and JavaScript, on a Qt/C++ processing engine." }
      - { name: Faster data, text: "Designed the TCP layer between the two, which standardized how they talk and cut the wait for data." }
      - { name: Testing, text: "Wrote MATLAB scripts that verify the software automatically, with less testing by hand." }
      - { name: Tooling, text: "Replaced old C++ tools with Python scripts." }
    tools: [Electron, JavaScript, Qt, C/C++, Python, MATLAB, TCP]
  - role: B.Sc. in Computer Science, with co-op
    company: Simon Fraser University
    short: SFU
    place: Burnaby, BC
    when: Graduated Oct 2026
    did: "I also built things on the side while I was studying."
    results:
      - { name: Drip, text: "A wardrobe app. It cuts the background out of photos of your clothes, sorts them into a searchable closet and suggests outfits." }
      - { name: GestureGenius, text: "Recognizes social signals in a classroom in real time, for a virtual agent in Unity. The LSTM classifier reached 92% cross-validation accuracy, at 50\u00a0ms a frame." }
      - { name: Wall-E, text: "Worked on the Discord bot of a student community with more than 10,000 members, and made course lookups 70% faster." }
    tools: [Python, Swift, PyTorch, TensorFlow, OpenCV, MediaPipe, Unity, Discord.py]
---
