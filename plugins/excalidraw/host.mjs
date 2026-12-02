import { PluginPublicError } from "@litzio/plugin-sdk";
import { drawingSessions } from "./drawing.mjs";
import { DrawingError } from "./scene.mjs";

function publicError(error, code, message) {
  throw new PluginPublicError(code, error instanceof DrawingError ? error.message : message);
}

export function activate() {
  const drawings = drawingSessions();
  return {
    status: () => ({ available: true, message: "준비됨" }),
    operations: {
      open: ({ path }) => {
        try {
          return drawings.open(path);
        } catch (error) {
          publicError(error, "drawing_open_failed", "그림 파일을 읽지 못했습니다.");
        }
      },
      close: ({ id }) => {
        drawings.close(id);
        return { closed: true };
      },
      save: ({ id, svg }) => {
        try {
          drawings.save(id, svg);
          return { saved: true };
        } catch (error) {
          publicError(error, "drawing_save_failed", "그림 파일의 저장 결과를 확인하세요.");
        }
      },
    },
    dispose() {
      drawings.clear();
    },
  };
}
