interface AttendedPromptInput {
  readonly item: string;
  readonly repo: string;
  readonly title: string;
  readonly body: string;
  readonly acceptance: readonly string[];
}

const placeholder = '{{ input }}';

// An attended design prompt with its one placeholder replaced by the item as JSON. The deployment
// can't import the prompt template package, so this is a plain replace.
export function fillAttendedPrompt(template: string, input: AttendedPromptInput): string {
  return template.replace(placeholder, () => JSON.stringify(input, null, 2));
}
