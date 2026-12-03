# Reporting Security Issues

We take security seriously. If you believe you have found a security vulnerability in this project, please report it privately so that it can be assessed and fixed before it is publicly described.

**Please do not open a public GitHub issue for a security problem.**

Instead, report it through the [AWS Vulnerability Disclosure Program on HackerOne](https://hackerone.com/aws_vdp), or by email to [aws-security@amazon.com](mailto:aws-security@amazon.com). The [vulnerability reporting page](https://aws.amazon.com/security/vulnerability-reporting/) describes the process in more detail.

Reports are handled under coordinated disclosure, so we will work with you on the timing of any public description of the issue.

## What is in scope

This project is a document format and a set of editor plugins that run entirely on the reader's own machine. There is no server, no network communication and no telemetry, so the interesting surface is narrow.

The most relevant area is the comment parser, which reads JSON payloads out of Markdown documents that may have come from an untrusted source. Findings that concern parsing untrusted document content, escaping of comment payloads, or a plugin mishandling a document in a way that affects the host editor are all in scope.

## Thank you

We appreciate the time and effort involved in finding and reporting security issues, and we would rather hear about a problem from you than from someone exploiting it.
