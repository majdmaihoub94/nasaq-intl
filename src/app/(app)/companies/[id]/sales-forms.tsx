"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  addContactAction, createDraftAction, createTaskAction, deleteContactAction, editDraftAction, recordOutreachAction, updateContactAction,
} from "@/app/actions/sales";
import { ActionForm, CheckField, Field, SubmitButton } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { CHANNEL_LABELS, LAWFUL_BASIS_LABELS } from "@/domain/labels";
import { CHANNELS, OUTCOMES, OUTCOMES_BY_CHANNEL, type Channel } from "@/domain/outreach";

type Option = { id: string; name: string };

function FormDialog({ trigger, title, description, children }: { trigger: React.ReactNode; title: string; description?: React.ReactNode; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
        </DialogHeader>
        {children(() => setOpen(false))}
      </DialogContent>
    </Dialog>
  );
}

export interface ContactValues {
  id: string; fullName: string; jobTitle: string; email: string; phone: string; linkedinUrl: string; roleConfirmed: boolean; lawfulBasis: keyof typeof LAWFUL_BASIS_LABELS; lawfulBasisNote: string; notes: string;
}

export function ContactDialog({ companyId, contact, claims }: { companyId: string; contact?: ContactValues; claims?: boolean }) {
  const [basis, setBasis] = useState<string>(contact?.lawfulBasis ?? "not_assessed");
  return (
    <FormDialog trigger={<Button variant={contact ? "ghost" : "outline"} size={contact ? "sm" : "default"}>{contact ? "Edit" : "Add contact"}</Button>} title={contact ? "Edit contact" : "Add a contact"}
      description={claims ? "Adding a contact makes this company yours." : "Record only business contact details the person or their company made available."}>
      {(close) => (
        <ActionForm action={contact ? updateContactAction.bind(null, companyId, contact.id) : addContactAction.bind(null, companyId)} success={contact ? "Contact updated" : "Contact added"} onSuccess={close} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" name="fullName" optional>{(c) => <Input {...c} defaultValue={contact?.fullName} dir="auto" autoComplete="off" />}</Field>
            <Field label="Job title" name="jobTitle" optional>{(c) => <Input {...c} defaultValue={contact?.jobTitle} dir="auto" autoComplete="off" />}</Field>
            <Field label="Work email" name="email" optional hint={contact?.email ? "Changing it resets the check." : undefined}>{(c) => <Input {...c} defaultValue={contact?.email} type="email" autoComplete="off" />}</Field>
            <Field label="Work phone" name="phone" optional>{(c) => <Input {...c} defaultValue={contact?.phone} type="tel" autoComplete="off" />}</Field>
          </div>
          <Field label="LinkedIn profile" name="linkedinUrl" optional hint="The address of their public profile. Nothing is read from LinkedIn.">{(c) => <Input {...c} defaultValue={contact?.linkedinUrl} inputMode="url" autoComplete="off" />}</Field>
          <CheckField name="roleConfirmed" label="I confirmed their role" hint="For example on a call or from their own company's website." defaultChecked={contact?.roleConfirmed} />
          <Field label="Lawful basis for contacting them" name="lawfulBasis" hint="Nobody can be contacted until this is recorded.">{(c) => (
            <NativeSelect {...c} value={basis} onChange={(e) => setBasis(e.target.value)}>{Object.entries(LAWFUL_BASIS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</NativeSelect>
          )}</Field>
          {basis !== "not_assessed" ? <Field label="Why it applies" name="lawfulBasisNote" hint="For example: designs villas where our systems are specified; met at a trade show.">{(c) => <Input {...c} defaultValue={contact?.lawfulBasisNote} dir="auto" />}</Field> : null}
          <Field label="Notes" name="notes" optional>{(c) => <Textarea {...c} defaultValue={contact?.notes} rows={2} dir="auto" />}</Field>
          <SubmitButton className="justify-self-end">{contact ? "Save contact" : "Add contact"}</SubmitButton>
        </ActionForm>
      )}
    </FormDialog>
  );
}

/** Removing someone can also stop any further contact with them. */
export function RemoveContact({ companyId, contactId, name }: { companyId: string; contactId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const run = (suppress: boolean) => start(async () => {
    const result = await deleteContactAction(companyId, contactId, suppress).catch(() => ({ ok: false as const, error: "The server could not be reached. Check your connection and try again." }));
    if (!result.ok) return void toast.error(result.error);
    toast.success(suppress ? "Removed, and they will not be contacted again" : "Contact removed");
    setOpen(false);
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
      <DialogTrigger asChild><Button variant="ghost" size="sm">Remove</Button></DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove <bdi>{name}</bdi>?</DialogTitle>
          <DialogDescription>Their drafts are deleted. If they asked not to be contacted, keep their address on the do-not-contact list so that a later search cannot add them again.</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={pending} onClick={() => run(false)}>Remove only</Button>
          <Button variant="destructive" disabled={pending} onClick={() => run(true)}>{pending ? "Working…" : "Remove and do not contact"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DraftDialog({ companyId, contacts, claude, claims }: { companyId: string; contacts: (Option & { channels: Channel[] })[]; claude: string | null; claims?: boolean }) {
  // Until someone picks, the first contact is meant, including one added after this page first rendered.
  const [picked, setContactId] = useState<string | null>(null);
  const contactId = picked ?? contacts[0]?.id ?? "";
  const allowed = contacts.find((c) => c.id === contactId)?.channels ?? ["whatsapp", "in_person"];
  const [channel, setChannel] = useState<Channel>(allowed[0] ?? "email");
  const [writer, setWriter] = useState<"me" | "claude">(claude ? "me" : "claude");
  const current = allowed.includes(channel) ? channel : allowed[0];
  const byClaude = writer === "claude" && !claude;
  return (
    <FormDialog trigger={<Button>New message</Button>} title="Draft a message"
      description={<>Nothing is sent from here. After you approve it, send it from your own email or phone, then record it.{claims ? " Drafting makes this company yours." : ""}</>}>
      {(close) => (
        <ActionForm action={(form) => createDraftAction(companyId, byClaude, form)} success={byClaude ? "Claude is writing the draft" : "Draft saved"} onSuccess={close} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="To" name="contactId">{(c) => (
              <NativeSelect {...c} value={contactId} onChange={(e) => setContactId(e.target.value)}>
                {contacts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                <option value="">The company, no named person</option>
              </NativeSelect>
            )}</Field>
            <Field label="Channel" name="channel">{(c) => (
              <NativeSelect {...c} value={current ?? ""} onChange={(e) => setChannel(e.target.value as Channel)} disabled={!allowed.length}>
                {CHANNELS.filter((ch) => allowed.includes(ch)).map((ch) => <option key={ch} value={ch}>{CHANNEL_LABELS[ch]}</option>)}
              </NativeSelect>
            )}</Field>
          </div>
          {!allowed.length ? <p className="text-destructive">This person cannot be contacted on any channel. Check their lawful basis, details and the do-not-contact list.</p> : null}
          <Field label="Language" name="language">{(c) => <NativeSelect {...c} defaultValue="en"><option value="en">English</option><option value="ar">Arabic</option></NativeSelect>}</Field>
          <Field label="What is it for?" name="purpose" hint="For example: introduce lighting control for their villa projects and ask for a short call.">{(c) => <Input {...c} dir="auto" />}</Field>
          <fieldset>
            <legend className="mb-1 font-medium">Who writes it</legend>
            <div className="flex flex-wrap gap-x-5">
              <label className="flex items-center gap-2 max-md:min-h-10"><input type="radio" name="writer" checked={writer === "me"} onChange={() => setWriter("me")} className="size-4 accent-primary" />I will</label>
              <label className="flex items-center gap-2 max-md:min-h-10"><input type="radio" name="writer" checked={writer === "claude"} onChange={() => setWriter("claude")} disabled={Boolean(claude)} className="size-4 accent-primary" />Claude, from the evidence</label>
            </div>
            {claude ? <p className="text-muted-foreground">Drafting with Claude is not configured. {claude}</p> : writer === "claude" ? <p className="text-muted-foreground">Claude uses only the recorded evidence, and its draft waits for your review. Facts it cannot back are not kept.</p> : null}
          </fieldset>
          {writer === "me" ? (
            <>
              {current === "email" ? <Field label="Subject" name="subject">{(c) => <Input {...c} dir="auto" />}</Field> : null}
              <Field label={current === "phone" || current === "in_person" ? "Talking points" : "Message"} name="body">{(c) => <Textarea {...c} rows={7} dir="auto" />}</Field>
            </>
          ) : null}
          <SubmitButton className="justify-self-end" disabled={!allowed.length}>{byClaude ? "Ask Claude to draft" : "Save draft"}</SubmitButton>
        </ActionForm>
      )}
    </FormDialog>
  );
}

export function EditDraft({ draftId, channel, subject, body }: { draftId: string; channel: Channel; subject: string; body: string }) {
  return (
    <FormDialog trigger={<Button variant="outline" size="sm">Edit</Button>} title="Edit draft" description="A changed draft needs approving again.">
      {(close) => (
        <ActionForm action={editDraftAction.bind(null, draftId)} success="Draft saved" onSuccess={close} className="grid gap-3">
          {channel === "email" ? <Field label="Subject" name="subject">{(c) => <Input {...c} defaultValue={subject} dir="auto" />}</Field> : <input type="hidden" name="subject" value="" />}
          <Field label="Message" name="body">{(c) => <Textarea {...c} defaultValue={body} rows={10} dir="auto" />}</Field>
          <SubmitButton className="justify-self-end">Save draft</SubmitButton>
        </ActionForm>
      )}
    </FormDialog>
  );
}

/** What happened when the salesperson made contact. Refusals are always recordable, even outside calling hours. */
export function RecordOutreach({ companyId, contacts, draft, label = "Record contact", callingNow }: {
  companyId: string; contacts: Option[]; draft?: { id: string; contactId: string | null; channel: Channel }; label?: string; callingNow: boolean;
}) {
  const [channel, setChannel] = useState<Channel>(draft?.channel ?? "phone");
  const outcomes = OUTCOMES_BY_CHANNEL[channel];
  return (
    <FormDialog trigger={<Button variant={draft ? "default" : "outline"} size={draft ? "sm" : "default"}>{label}</Button>} title={draft ? "Record what happened" : "Record contact"}
      description="Record a message you sent from your own account, or a call or visit you made.">
      {(close) => (
        <ActionForm action={recordOutreachAction.bind(null, companyId)} success="Recorded" onSuccess={close} className="grid gap-3">
          {draft ? (
            <>
              <input type="hidden" name="draftId" value={draft.id} />
              <input type="hidden" name="contactId" value={draft.contactId ?? ""} />
              <input type="hidden" name="channel" value={draft.channel} />
            </>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="With" name="contactId">{(c) => (
                <NativeSelect {...c} defaultValue={contacts[0]?.id ?? ""}>{contacts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}<option value="">The company, no named person</option></NativeSelect>
              )}</Field>
              <Field label="Channel" name="channel">{(c) => (
                <NativeSelect {...c} value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>{CHANNELS.map((ch) => <option key={ch} value={ch}>{CHANNEL_LABELS[ch]}</option>)}</NativeSelect>
              )}</Field>
            </div>
          )}
          <Field label="Outcome" name="outcome" hint={channel === "phone" && !callingNow ? "Calls can be recorded from 09:00 to 18:00, UAE time. A request not to be contacted can be recorded at any time." : undefined}>{(c) => (
            <NativeSelect {...c} key={channel} defaultValue={outcomes[0]}>{outcomes.map((o) => <option key={o} value={o}>{OUTCOMES[o]}</option>)}</NativeSelect>
          )}</Field>
          <Field label="Notes" name="notes" optional>{(c) => <Textarea {...c} rows={3} dir="auto" />}</Field>
          <p className="text-muted-foreground">If they asked not to be contacted, their email and phone go on the do-not-contact list.</p>
          <SubmitButton className="justify-self-end">Record</SubmitButton>
        </ActionForm>
      )}
    </FormDialog>
  );
}

export function TaskDialog({ companyId, contacts, members, me }: { companyId: string; contacts: Option[]; members: Option[]; me: string }) {
  return (
    <FormDialog trigger={<Button variant="outline" size="sm">Add task</Button>} title="Add a task">
      {(close) => (
        <ActionForm action={createTaskAction.bind(null, companyId)} success="Task added" onSuccess={close} className="grid gap-3">
          <Field label="What needs doing" name="title">{(c) => <Input {...c} dir="auto" placeholder="Call back about the Jumeirah villa" />}</Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Due" name="dueOn" optional>{(c) => <Input {...c} type="date" />}</Field>
            {contacts.length ? <Field label="About" name="contactId" optional>{(c) => <NativeSelect {...c} defaultValue=""><option value="">Nobody in particular</option>{contacts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect>}</Field> : null}
            {members.length ? <Field label="For" name="assignedTo">{(c) => <NativeSelect {...c} defaultValue={me}>{members.map((m) => <option key={m.id} value={m.id}>{m.id === me ? "Me" : m.name}</option>)}</NativeSelect>}</Field> : null}
          </div>
          <Field label="Notes" name="notes" optional>{(c) => <Textarea {...c} rows={2} dir="auto" />}</Field>
          <SubmitButton className="justify-self-end">Add task</SubmitButton>
        </ActionForm>
      )}
    </FormDialog>
  );
}
