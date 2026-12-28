import type { ProcessExit } from '@boxxy/kit/server';
import type { ImpProcess } from './types.ts';

// a result is a few hundred KiB at most, and an imp a pull request took over can print without end
const maxOutputBytes = 5 * 1024 * 1024;

export type ImpOutput =
  | { readonly kind: 'exit'; readonly exit: ProcessExit }
  | { readonly kind: 'signal'; readonly signal: string }
  | { readonly kind: 'too-long'; readonly maxBytes: number }
  | { readonly kind: 'lost'; readonly reason: string };

// Reads both streams to their end, counting the bytes as they arrive, and ends the command past the
// limit.
export async function readImpOutput(command: ImpProcess, onOutput: () => void): Promise<ImpOutput> {
  let bytes = 0;

  const readStream = async (stream: ReadableStream<Uint8Array>): Promise<string> => {
    const decoder = new TextDecoder();

    let text = '';

    for await (const chunk of stream) {
      bytes += chunk.byteLength;

      if (bytes > maxOutputBytes) {
        command.close();
        break;
      }

      onOutput();

      text += decoder.decode(chunk, { stream: true });
    }

    return text + decoder.decode();
  };

  try {
    const [stdout, stderr, exit] = await Promise.all([
      readStream(command.stdout),
      readStream(command.stderr),
      command.exit,
    ]);

    if (bytes > maxOutputBytes) {
      return { kind: 'too-long', maxBytes: maxOutputBytes };
    }

    return exit.code === null
      ? { kind: 'signal', signal: String(exit.signal) }
      : { kind: 'exit', exit: { code: exit.code, stdout, stderr } };
  } catch (error) {
    // closing a command past the limit ends its exit with an error too
    if (bytes > maxOutputBytes) {
      return { kind: 'too-long', maxBytes: maxOutputBytes };
    }

    return { kind: 'lost', reason: error instanceof Error ? error.message : String(error) };
  }
}
