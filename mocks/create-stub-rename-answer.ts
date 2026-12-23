import type { InterceptHandler } from '@zgeoff/testing/github';
import { z } from 'zod';

interface Rename {
  readonly from: string;
  readonly to: string;
}

const fileSchema = z.looseObject({ filename: z.string() });

const answerSchema = z.looseObject({
  files: z.array(fileSchema).optional(),
  changed_files: z.number().optional(),
});

// GitHub lists a moved file once, with its previous name. The shared fake lists a removal and an
// addition, and counts both.
export function createStubRenameAnswer(rename: Rename): InterceptHandler {
  return async (_request, answer) => {
    const response = await answer();

    if (!response.ok) {
      return response;
    }

    const content: unknown = await response.json();

    const body = answerSchema.parse(content);

    return Response.json({
      ...body,
      ...(body.changed_files !== undefined && { changed_files: body.changed_files - 1 }),
      ...(body.files !== undefined && {
        files: body.files
          .filter((file) => file.filename !== rename.from)
          .map((file) =>
            file.filename === rename.to
              ? Object.assign(file, { status: 'renamed', previous_filename: rename.from })
              : file,
          ),
      }),
    });
  };
}
