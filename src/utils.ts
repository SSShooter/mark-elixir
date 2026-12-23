import * as vscode from 'vscode';

export async function getFileContentAsString(uri: vscode.Uri): Promise<string> {
  try {
    const fileData = await vscode.workspace.fs.readFile(uri);
    return fileData.toString();
  } catch (error) {
    vscode.window.showErrorMessage(`Error reading file: ${error}`);
    throw error;
  }
}
