export interface ServerEvent {
  readonly event: string;
  readonly data: string;
}

export interface EventParser {
  // Takes the next text of the stream, and returns each event it completes.
  readonly push: (text: string) => readonly ServerEvent[];
}

// Frames a server-sent events stream into events, with no I/O. A line that starts with a colon is a
// comment, and an event with no data lines is dropped.
export function createEventParser(): EventParser {
  let buffer = '';
  let eventName = 'message';
  let dataLines: string[] = [];

  return {
    push: (text) => {
      buffer += text;

      const lines = buffer.split(/\r\n|\r|\n/u);

      buffer = lines.pop() ?? '';

      const events: ServerEvent[] = [];

      for (const line of lines) {
        if (line === '') {
          if (dataLines.length > 0) {
            events.push({ event: eventName, data: dataLines.join('\n') });
          }

          eventName = 'message';
          dataLines = [];
        } else if (!line.startsWith(':')) {
          const separator = line.indexOf(':');
          const field = separator === -1 ? line : line.slice(0, separator);
          const rawValue = separator === -1 ? '' : line.slice(separator + 1);
          const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue;

          if (field === 'event') {
            eventName = value;
          } else if (field === 'data') {
            dataLines.push(value);
          }
        }
      }

      return events;
    },
  };
}
