export function dalayonEmailRaw(options: {
  from: string;
  to: string;
  subject: string;
  date: Date;
  body: { text: string; html: string };
  messageId?: string;
  parent?: { messageId: string; references: string[] };
}): string;
