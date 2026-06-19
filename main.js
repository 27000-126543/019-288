const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;
const dataPath = path.join(app.getPath('userData'), 'evidence-data.json');

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: '召回舆情证据整理工具',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      enableRemoteModule: true
    }
  });

  mainWindow.loadFile('index.html');
  mainWindow.setMenuBarVisibility(true);
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('load-data', async () => {
  try {
    if (fs.existsSync(dataPath)) {
      const data = fs.readFileSync(dataPath, 'utf-8');
      return JSON.parse(data);
    }
    return { clues: [], evidencePacks: [], riskNotes: [] };
  } catch (err) {
    console.error('加载数据失败:', err);
    return { clues: [], evidencePacks: [], riskNotes: [] };
  }
});

ipcMain.handle('save-data', async (event, data) => {
  try {
    fs.writeFileSync(dataPath, JSON.stringify(data, null, 2), 'utf-8');
    return { success: true };
  } catch (err) {
    console.error('保存数据失败:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('select-directory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  return result.filePaths;
});

ipcMain.handle('select-files', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '所有文件', extensions: ['*'] },
      { name: '图片', extensions: ['jpg', 'jpeg', 'png', 'gif', 'bmp'] },
      { name: '文档', extensions: ['pdf', 'doc', 'docx', 'txt'] }
    ]
  });
  return result.filePaths;
});

ipcMain.handle('copy-file-to-userdata', async (event, sourcePath) => {
  try {
    const fileName = path.basename(sourcePath);
    const timestamp = Date.now();
    const destDir = path.join(app.getPath('userData'), 'files');
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }
    const destName = `${timestamp}_${fileName}`;
    const destPath = path.join(destDir, destName);
    fs.copyFileSync(sourcePath, destPath);
    return { success: true, filePath: destPath, fileName: fileName };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
