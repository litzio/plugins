export function sceneKey(editor) {
  const { viewBackgroundColor, gridModeEnabled, gridSize, gridStep } = editor.getAppState();
  return JSON.stringify([
    viewBackgroundColor, gridModeEnabled, gridSize, gridStep,
    editor.getSceneElements().map(({ id, versionNonce }) => [id, versionNonce]),
  ]);
}

export function drawingExportOptions(editor) {
  return {
    elements: editor.getSceneElements(),
    appState: {
      ...editor.getAppState(),
      exportWithDarkMode: false,
      exportEmbedScene: true,
    },
    files: editor.getFiles(),
  };
}
