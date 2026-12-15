export const buttonStyles = ['primary', 'secondary', 'link'] as const;

export type ButtonStyle = typeof buttonStyles[number];

export function buttonStyleClass(style?: string | null) {
  if (style === 'secondary') return 'button-secondary';
  if (style === 'link') return 'button-link';
}
