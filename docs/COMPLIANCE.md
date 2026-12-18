# Compliance notes

Engineering notes, not legal advice. Have UAE counsel confirm them before salespeople use Phase 3.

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
- Searches Tavily for public mentions of a researched company, including its social media. Only search excerpts are used: the app never visits social media sites, and LinkedIn excerpts are discarded, keeping the link alone.
- Sends page text and evidence to Firecrawl and Anthropic, which process it outside the UAE. **Open question:** whether PDPL transfer rules need anything further for this.
- Deletes page text once evidence has been extracted.
- Marks nothing as verified by itself. Only a person can.

## What Phase 3 does

- **Stores business contacts:** name, job title, work email, work phone and LinkedIn profile address, from a person, Apollo or Hunter. Each records where it came from, when, and under which licence note. Apollo is asked not to reveal personal emails or phone numbers. Hunter's generic addresses such as info@ are not stored as people.
- **Lawful basis:** every contact has one, "not assessed" until a salesperson records a basis and why it applies. Nobody can be drafted to or recorded as contacted while it is not assessed. Who set it and when is kept.
- **Do-not-contact list:** emails, phone numbers and company domains, for every channel or one. Any member can add an entry; only an admin can remove one. A database trigger refuses drafts and outreach records for anyone on it, whatever code path tries. Recording "asked not to be contacted" adds the person's email and phone, or the company's domain when no person is named. Removing a contact can add them too, so a later search cannot bring them back.
- **Calling hours:** calls can be recorded only from 09:00 to 18:00, UAE time, and phone links are offered only then. A request not to be contacted can be recorded at any time.
- **Nothing is sent by the app.** Drafts need an explicit approval, checked again at that moment, and are then sent by the salesperson from their own account. No mailbox, LinkedIn account or WhatsApp account is connected. LinkedIn is used only for links to profiles and searches.
- **Claude drafts** see the company's evidence, the purpose, and the contact's name and job title. Not their email or phone. Website evidence naming other people is left out.
- **Access and deletion:** Settings, Personal data (admins only) finds everything stored about a person by email, phone or name, and deletes their contact records, drafts and outreach notes. Outreach counts stay without the person. Their address can stay on the do-not-contact list. The audit log records the action, never the name or address.

## Still open before salespeople use Phase 3

1. Counsel's answers to the open questions above, especially business-to-business calls and consent for business contacts.
2. Whether Nasaq needs telemarketing approval and must check the national Do Not Call Registry. The app has no registry check.
3. Frequency limits for repeat calls, which the app does not enforce yet.
4. Apollo and Hunter terms on keeping records after cancellation, and transfers outside the UAE.
