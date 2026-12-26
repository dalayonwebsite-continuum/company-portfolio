export interface DalayonEmailOptions {
  eyebrow: string;
  title: string;
  intro?: string;
  sections?: { heading?: string; text?: string; rows?: { label: string; value: string | number }[] }[];
  actions?: { label: string; url: string }[];
  footer: string;
}

export function renderDalayonEmail(options: DalayonEmailOptions): { text: string; html: string };
