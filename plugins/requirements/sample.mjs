import { readFile, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

export const SAMPLE_URL = new URL("./samples/obc-customer-spec.md", import.meta.url);
export const SAMPLE_BASE_NAME = "OBC 고객 사양 샘플";
export const MAX_SAMPLE_ATTEMPTS = 50;

export function sampleFileName(attempt) {
  return attempt === 1 ? `${SAMPLE_BASE_NAME}.md` : `${SAMPLE_BASE_NAME} (${attempt}).md`;
}

// 지정한 폴더에 샘플 문서를 고정 이름으로 배타 저장한다.
// 이미 있으면 덮어쓰지 않고 (2), (3)… 순으로 비어 있는 다음 이름을 시도한다.
export async function saveSample(folder) {
  if (typeof folder !== "string" || !isAbsolute(folder)) {
    return {
      error: {
        code: "invalid_path",
        message: "샘플 문서를 저장할 폴더의 절대 경로를 넣으세요.",
      },
    };
  }
  let info;
  try {
    info = await stat(folder);
  } catch {
    return {
      error: {
        code: "invalid_path",
        message: "샘플 문서를 저장할 폴더를 찾지 못했습니다.",
      },
    };
  }
  if (!info.isDirectory()) {
    return {
      error: {
        code: "invalid_path",
        message: "샘플 문서를 저장할 위치는 폴더여야 합니다.",
      },
    };
  }
  const bytes = await readFile(SAMPLE_URL);
  for (let attempt = 1; attempt <= MAX_SAMPLE_ATTEMPTS; attempt++) {
    const name = sampleFileName(attempt);
    const target = join(folder, name);
    try {
      await writeFile(target, bytes, { flag: "wx" });
      return { path: target, name };
    } catch (error) {
      if (error?.code === "EEXIST") continue;
      return {
        error: {
          code: "write_failed",
          message: `샘플 문서를 저장하지 못했습니다: ${name}.`,
        },
      };
    }
  }
  return {
    error: {
      code: "already_exists",
      message: `같은 폴더에 샘플 문서가 이미 ${MAX_SAMPLE_ATTEMPTS}개 있어 새 이름으로 저장하지 못했습니다. 다른 폴더를 고르거나 기존 샘플을 정리하세요.`,
    },
  };
}
