import 'dotenv/config'
import { Client } from 'ssh2';
import Logger from './logs.js';
import sshConfig from './serverParams.js';
import currentConfig from './serverParams.js';

export function setServerParams(adr, login, pass, folder, port ) {
    currentConfig.fillParams(adr, login, pass, folder, port)
}

export function checkSSHConnection(adr, login, pass, port,logs) {
    const config = {
        host: adr,
        port: port,
        username: login,
        password: pass,
        readyTimeout: process.env.READY_TIMEOUT
    }
    const conn = new Client(); 
    return new Promise((resolve) => {
        // Таймаут для всего соединения
        const connectionTimeout = setTimeout(() => {
            logs.addlog(`Таймаут подключения к серверу`);
            conn.end();
            resolve(false);
        }, process.env.CONNECTION_TIMEOUT);

        conn.on('ready', () => {
            clearTimeout(connectionTimeout);
            logs.addlog(`Соединение с сервером успешно установлено`);
            conn.end();
            resolve(true);
        });

        conn.on('error', (err) => {
            clearTimeout(connectionTimeout);
            logs.addlog(`Ошибка подключения к серверу. Причина:`);
            logs.addlog(`${err.message}`)
            resolve(false);
        });

        conn.on('end', () => {
            logs.addlog(`Соединение с сервером закрыто`);
        });

        conn.on('close', () => {
            // Соединение полностью закрыто
        });
        // Пытаемся подключиться
        conn.connect(config);
    });
}


export async function checkFolderAndCreateFile(archiveAsBase64, foldersChain,archiveName, logs) {
    let finalWay = ""
    const conn = new Client();
    const config = {
        host: currentConfig.serverAddres,
        port: currentConfig.serverPort,
        username: currentConfig.login,
        password: currentConfig.password,
        readyTimeout: process.env.READY_TIMEOUT
    }
    try {
        await new Promise(async (resolve, reject) => {
            const connectionTimeout = setTimeout(() => {
                logs.addlog("Таймаут подключения");
                conn.end();
                reject(new Error("Таймаут подключения"));
            }, process.env.CONNECTION_TIMEOUT);
            conn.on('ready', async () => {
                clearTimeout(connectionTimeout);
                logs.addlog("Подключение к серверу установлено");
                try {
                    const sftp = await new Promise((sftpResolve, sftpReject) => {
                        conn.sftp((err, sftp) => {
                            if (err) {
                                return sftpReject(err);
                            }
                            sftpResolve(sftp);
                        });
                    });
                    let pathWay = currentConfig.rootFolder;//Будет изменено на получение данных из окружения
                    const rootFolder = foldersChain.find(folder => folder.isRoot === true);
                    const folderPath = [];
                    let currentFolder = rootFolder;
                    const processedFolders = new Set();
                    while (currentFolder) {
                        // Защита от циклических зависимостей
                        if (processedFolders.has(currentFolder.name)) {
                            throw new Error(`Обнаружена циклическая зависимость в папке: ${currentFolder.name}`);
                        }
                        processedFolders.add(currentFolder.name);

                        folderPath.push(currentFolder.name);

                        // Создаем текущую папку
                        const currentFullPath = pathWay + folderPath.join('/') + '/';
                        await ensureDirectoryExists(sftp, currentFullPath, logs);

                        // Если достигли финальной папки - выходим
                        if (currentFolder.isFinal) {
                            finalWay = currentFullPath;
                            logs.addlog("Достигнута финальная папка: " + currentFolder.name);
                            break;
                        }

                        //   Находим следующую папку
                        currentFolder = foldersChain.find(folder =>
                            folder.headfolder === currentFolder.name && !processedFolders.has(folder.name)
                        );

                        if (!currentFolder) {
                            throw new Error(`Не найдена следующая папка после: ${folderPath[folderPath.length - 1]}`);
                        }
                    }
                    //Записываем файл с обработкой ошибок
                    if (finalWay) {
                        await writeFile(sftp, finalWay, archiveAsBase64, `${archiveName}.zip`, logs);
                        logs.addlog(`Файл успешно создан в: ${finalWay}${archiveName}.zip`);
                    } else {
                        throw new Error("Не удалось определить конечный путь для файла");
                    }
                    conn.end();
                    resolve(true);

                } catch (error) {
                    logs.addlog(`Ошибка при работе с SFTP: ${error.message}`);
                    conn.end();
                    reject(error);
                }
            })
            conn.on('error', (err) => {
                clearTimeout(connectionTimeout);
                logs.addlog(`Ошибка подключения: ${err.message}`);
                conn.end();
                reject(err);
            });
            conn.on('end', () => {
                logs.addlog("Соединение с сервером закрыто");
            });

            conn.connect(config);
        })
    } catch (error) {
        // Обработка ошибок
        logs.addlog(`Критическая ошибка в checkFolderAndCreateFile: ${error.message}`);
        throw error;
    } finally {
        // закрываем соединение
        if (conn && typeof conn.end === 'function') {
            try {
                conn.end();
            } catch (e) {
                // Игнорируем ошибки при закрытии
            }
        }
    }
    return finalWay
}


async function ensureDirectoryExists(sftp, path, logs) {
    //Убираем лишние слеши
    const validatedPath = path.replace(/\/+/g, '/').replace(/\/$/, '');
    logs.addlog(`Проверка наличия папки: ${validatedPath}`);
    return new Promise((resolve, reject) => {
        sftp.stat(validatedPath, (err) => {
            if (err) {
                logs.addlog(`Папка не найдена. Создание: ${validatedPath}`);
                sftp.mkdir(validatedPath, { recursive: false }, (mkdirErr) => {
                    if (mkdirErr) {
                        // 🔥 УЛУЧШЕНИЕ 10: Более детальные сообщения об ошибках
                        let errorMessage = `Ошибка создания папки ${validatedPath}: ${mkdirErr.message}`;
                        if (mkdirErr.code === 4) { // SFTP ошибка "Failure"
                            errorMessage += " (возможно, нет прав на запись)";
                        }
                        logs.addlog(errorMessage);
                        return reject(new Error(errorMessage));
                    }
                    logs.addlog(`Папка успешно создана: ${validatedPath}`);
                    resolve();
                });
            } else {
                logs.addlog(`Папка уже существует: ${validatedPath}`);
                resolve();
            }
        });
    });
}  


async function writeFile(sftp, path, content, fileName, logs) {
    const validatedPath = path.replace(/\/+/g, '/');
    const fullFilePath = validatedPath + fileName;

    if (!content || typeof content !== 'string') {
        throw new Error("Контент файла должен быть строкой в формате Base64");
    }

    logs.addlog(`Создание файла: ${fullFilePath}`);
    logs.addlog(`Размер контента: ${content.length} символов Base64`);

    return new Promise((resolve, reject) => {
        sftp.open(fullFilePath, 'w', (openErr, handle) => {
            if (openErr) {
                let errorMessage = `Ошибка открытия файла ${fullFilePath}: ${openErr.message}`;
                if (openErr.code === 2) {
                    errorMessage += " (файл не найден или нет прав)";
                } else if (openErr.code === 3) {
                    errorMessage += " (отказано в доступе)";
                }
                logs.addlog(errorMessage);
                return reject(new Error(errorMessage));
            }
            try {
                const buffer = Buffer.from(content, 'base64');
                logs.addlog(`Размер буфера для записи: ${buffer.length} байт`);
                sftp.write(handle, buffer, 0, buffer.length, 0, (writeErr) => {
                    if (writeErr) {
                        // Обработка ошибок записи
                        let errorMessage = `Ошибка записи файла ${fullFilePath}: ${writeErr.message}`;
                        if (writeErr.code === 3) {
                            errorMessage += " (недостаточно места на диске)";
                        }
                        logs.addlog(errorMessage);
                        sftp.close(handle);
                        return reject(new Error(errorMessage));
                    }

                    sftp.close(handle, (closeErr) => {
                        if (closeErr) {
                            logs.addlog(`Ошибка закрытия файла ${fullFilePath}: ${closeErr.message}`);
                            return reject(new Error(`Ошибка закрытия файла: ${closeErr.message}`));
                        }

                        logs.addlog(`Файл успешно записан: ${fullFilePath} (${buffer.length} байт)`);
                        resolve();
                    });
                });
            } catch (bufferError) {
                sftp.close(handle);
                logs.addlog(`Ошибка обработки контента: ${bufferError.message}`);
                reject(bufferError);
            }
        });
    });
}