# Compliance notes

Engineering notes, not legal advice. Have UAE counsel confirm them before Phase 3 introduces contacts and outreach.

## What applies

- **Telemarketing:** [Cabinet Resolution 56 of 2024](https://uaelegislation.gov.ae/en/legislations/2519/download) has applied since 27 August 2024, with penalties in [Resolution 57](https://uaelegislation.gov.ae/en/legislations/2523/download). [Published summaries](https://www.clydeco.com/en/insights/2024/07/uae-tightens-telemarketing-regulations-what-you-ne) describe prior approval, a Do Not Call Registry, calls only between 09:00 and 18:00, frequency limits, local numbers and call records. **Open question:** how the rules treat business-to-business calls. We did not find a clear answer.
- **Personal data:** Federal Decree-Law 45 of 2021 (PDPL) is in force, but sources in mid-2026 report its executive regulations were still unissued. A [new federal authority](https://www.morganlewis.com/pubs/2026/06/uae-establishes-federal-authority-for-artificial-intelligence-and-data) announced in June 2026 is expected to finalise them. **Open question:** consent requirements for marketing to business contacts.
- **Free zones:** DIFC and ADGM have their own data protection laws.

A contact detail being public does not mean it may be used for marketing.

## What Phase 1 does

- Stores no personal contacts. CSV import keeps only the company columns a user maps; every other column is discarded before anything is saved.
- Sends no messages.
- Requires a source description and a confirmation of lawful use for each CSV import, recorded in the audit log.
- Records provider, licence note and export permission on each source.
- Offers no data export.
- Clears third-party snippets after the retention period.
- Lets an administrator permanently delete a company and everything attached to it.

## What Phase 2 does

- Reads a company website only if its `robots.txt` allows it, a few pages at a time. It does not read a site's terms of use, so a site that forbids automated reading only in its terms must be left out by a person.
- **Stores some personal data:** the names and job titles of people whom a company names on its own website, and any the team enters. They are evidence about the company, with their source, and nothing is sent to them. Deleting the company deletes them.
- Sends page text and evidence to Firecrawl and Anthropic, which process it outside the UAE. **Open question:** whether PDPL transfer rules need anything further for this.
- Deletes page text once evidence has been extracted.
- Marks nothing as verified by itself. Only a person can.

## Required before Phase 3 goes live

Counsel's answers to the open questions, a lawful-basis field on contacts, suppression checks in the sending path, calling-hours checks, and a personal data access and deletion procedure.
