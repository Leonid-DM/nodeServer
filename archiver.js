import JSZip from 'jszip';
import logs from './logs.js'

export async function packFilesToArchive(allFiles, logs) {
    logs.addlog('Запущен процесс архивации')
    const zip = new JSZip()
    for (let archivingFile of allFiles) {
        logs.addlog('Архивируемый файл: ' + archivingFile.name);
        try {
            zip.file(`${archivingFile.name}`, archivingFile.body, { base64: true, createFolders: false });
        } catch (e) {
            logs.addlog('break on archiving');
        }
    }
    const zipBase64 = await zip.generateAsync({
        type: "base64",
        streamFiles: false
    });

    logs.addlog(`Архив сформирован`)
    return zipBase64
}