// Step 03 (copied from step 02): the notes data layer. Notes live in Workers KV (binding NOTES),
// never in the Worker's memory: Cloudflare runs many copies of this Worker,
// and any copy may answer the next call (book lesson 17.4).
import { z } from "zod";

// The kinds of note a sales rep writes. An enum stops the model inventing
// values like "phone call" or "Call": it must pick one of these.
export const NOTE_KINDS = ["call", "meeting", "email", "task", "general"] as const;

// One schema per shape: the TypeScript type, the runtime check and the JSON
// Schema the model reads all come from here.
export const Note = z.object({
  id: z.string().describe("The note's ID, for example 'note_1a2b3c4d'"),
  title: z.string(),
  body: z.string(),
  kind: z.enum(NOTE_KINDS),
  createdAt: z.string().describe("When the note was created, ISO 8601 in UTC"),
});
export type Note = z.infer<typeof Note>;

// What list_notes returns for each note: a short summary, not the full body,
// so a long list doesn't fill the model's context.
export const NoteSummary = Note.pick({ id: true, title: true, kind: true, createdAt: true });
export type NoteSummary = z.infer<typeof NoteSummary>;

// Every note key starts with this prefix, so KV's list() can find them all.
const PREFIX = "note:";

// IDs look like note_ plus 12 hex characters. The tool schemas check this
// pattern, so a made-up ID is refused before we touch KV.
export const NOTE_ID_PATTERN = /^note_[0-9a-f]{12}$/;

export function newNoteId(): string {
  return `note_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

export async function saveNote(kv: KVNamespace, note: Note): Promise<void> {
  // The summary is also stored as KV metadata, so list() can return it
  // without reading every note's full value.
  const summary: NoteSummary = {
    id: note.id,
    title: note.title,
    kind: note.kind,
    createdAt: note.createdAt,
  };
  await kv.put(PREFIX + note.id, JSON.stringify(note), { metadata: summary });
}

export async function readNote(kv: KVNamespace, id: string): Promise<Note | null> {
  const raw = await kv.get(PREFIX + id);
  if (raw === null) return null;
  // Parse with the schema, so a damaged value fails clearly here.
  return Note.parse(JSON.parse(raw));
}

export async function removeNote(kv: KVNamespace, id: string): Promise<void> {
  await kv.delete(PREFIX + id);
}

export async function listNotes(
  kv: KVNamespace,
  limit: number,
  cursor: string | undefined,
): Promise<{ notes: NoteSummary[]; nextCursor: string | null }> {
  const page = await kv.list<NoteSummary>({
    prefix: PREFIX,
    limit,
    ...(cursor ? { cursor } : {}),
  });
  const notes = page.keys
    .map((key) => NoteSummary.safeParse(key.metadata))
    .filter((result) => result.success)
    .map((result) => result.data);
  return { notes, nextCursor: page.list_complete ? null : page.cursor };
}
