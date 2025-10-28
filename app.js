'use strict';

import 'dotenv/config'
import express from 'express';
import { packFilesToArchive } from './archiver.js';
import Logger from './logs.js';
import { checkSSHConnection, setServerParams, checkFolderAndCreateFile } from './serverSender.js';
import currentConfig from './serverParams.js';
const PORT = process.env.serverPORT

const app = express();
app.use(express.json({
    limit: process.env.fileWeightLimit
}))

app.post('/checkAccessibilityByParams', async (req, res) => {
    const logs = new Logger()
    try {
        if (req.body && req.body.adr && req.body.log && req.body.pass && req.body.port) {
            logs.addlog("Указаны все необходимые параметры.Попытка подключения")
            checkSSHConnection(req.body.adr, req.body.log, req.body.pass, req.body.port, logs).then(result => {
                res.json({
                    success: result,
                    logs: logs.logs
                })
            })
        } else {
            logs.addlog("Не хватает параметров")
            if (req.body === undefined) logs.addlog("Отсутствует тело запроса")
            if (req.body.adr === undefined) logs.addlog("Не указан адрес сервера")
            if (req.body.log === undefined) logs.addlog("Не указан логин")
            if (req.body.pass === undefined) logs.addlog("Не указан пароль")
            if (req.body.port === undefined) logs.addlog("Не указан порт")
            res.json({
                success: false,
                logs: logs.logs
            })
        }
    } catch (error) {
        logs.addlog(`Критическая ошибка: ${error.message}`)
        res.status(500).json({
            success: false,
            logs: logs.logs
        })
    }
})

app.post('/setConnection', async (req, res) => {
    const logs = new Logger()
    if (req.body && req.body.adr && req.body.log && req.body.pass && req.body.rootFolder && req.body.port) {
        logs.addlog("Указаны все необходимые параметры.Создание файла конфига")
        setServerParams(req.body.adr, req.body.log, req.body.pass,req.body.rootFolder, req.body.port)
        res.status(200).json({
            logs: logs.logs
        })
    } else {
        logs.addlog("Не хватает параметров")
        if (req.body === undefined) logs.addlog("Отсутствует тело запроса")
        if (req.body.adr === undefined) logs.addlog("Не указан адрес сервера")
        if (req.body.log === undefined) logs.addlog("Не указан логин")
        if (req.body.pass === undefined) logs.addlog("Не указан пароль")
        if (req.body.rootFolder === undefined) logs.addlog("Не указана корневая папка")
        if (req.body.port === undefined) logs.addlog("Не указан порт")
        res.status(200).json({
            success: false,
            logs: logs.logs
        })
    }
})



app.post('/endpoint', async (req, res) => {
    const logs = new Logger();
    try {
        // Валидация обязательных полей
        if (!req.body || !req.body.arcivingFile || !req.body.archiveName) {
            logs.addlog("Отсутствуют обязательные параметры");
            return res.status(400).json({
                success: false,
                error: `Отсутствует обязательный параметр. Структура должна иметь следующий вид:
                {
                    "arcivingFile": [
                        {
                            "name": "name.txt",
                            "body": "Base64Body"
                        }
                    ],
                    "archiveName": "archive",
                    "foldersStructure": [
                        {
                            "isRoot": true,
                            "isFinal": false,
                            "name": "firstLevelFolder",
                            "headfolder": ""
                        }
                    ]
                }`,
                logs: logs.logs
            });
        }

        // Валидация типов данных
        if (!Array.isArray(req.body.arcivingFile)) {
            logs.addlog("Параметр arcivingFile должен быть массивом");
            return res.status(400).json({
                success: false,
                error: "arcivingFile должен быть массивом",
                logs: logs.logs
            });
        }

        logs.addlog('Количество файлов к архивации: ' + req.body.arcivingFile.length);

        // Шаг 1: Создание архива
        const archiveAsBase64 = await packFilesToArchive(req.body.arcivingFile, logs);
        logs.addlog('Архив успешно создан');

        // Проверка конфигурации сервера
        if (!currentConfig.paramsInserted) {
            logs.addlog("На сервере отсутствуют параметры авторизации");
            return res.status(215).json({
                success: false,
                error: "Нет параметров авторизации",
                logs: logs.logs
            });
        }

        // Валидация структуры папок
        if (!req.body.foldersStructure || !Array.isArray(req.body.foldersStructure)) {
            logs.addlog("Отсутствует или некорректная структура папок");
            return res.status(400).json({
                success: false,
                error: "foldersStructure должен быть массивом",
                logs: logs.logs
            });
        }

        if (req.body.foldersStructure.length === 0) {
            logs.addlog("Структура папок не может быть пустой");
            return res.status(400).json({
                success: false,
                error: "Структура папок не может быть пустой",
                logs: logs.logs
            });
        }

        // Валидация корневых и финальных папок
        const rootFolders = req.body.foldersStructure.filter(folder => folder.isRoot === true);
        const finalFolders = req.body.foldersStructure.filter(folder => folder.isFinal === true);

        if (rootFolders.length !== 1) {
            logs.addlog(`Некорректное количество корневых папок: ${rootFolders.length}`);
            return res.status(400).json({
                success: false,
                error: `Должна быть ровно одна корневая папка. Найдено: ${rootFolders.length}`,
                logs: logs.logs
            });
        }

        if (finalFolders.length !== 1) {
            logs.addlog(`Некорректное количество финальных папок: ${finalFolders.length}`);
            return res.status(400).json({
                success: false,
                error: `Должна быть ровно одна финальная папка. Найдено: ${finalFolders.length}`,
                logs: logs.logs
            });
        }

        // Шаг 2: Создание файлов и папок на сервере
        const resultPath = await checkFolderAndCreateFile(
            archiveAsBase64,
            req.body.foldersStructure,
            req.body.archiveName,
            logs
        );

        logs.addlog('Итоговый путь созданного файла: ' + resultPath);

        // Успешный ответ
        res.json({
            success: true,
            filePath: resultPath,
            logs: logs.logs
        });

        console.log(`Загрузка файла ${req.body.archiveName} Завершена успешно` );

    } catch (error) {
        // Единая обработка всех ошибок
        logs.addlog(`Критическая ошибка: ${error.message}`);
        console.error('Ошибка в endpoint:', error);

        res.status(500).json({
            success: false,
            error: "Внутренняя ошибка сервера",
            detailedError: process.env.NODE_ENV === 'development' ? error.message : undefined,
            logs: logs.logs
        });
    }
});




app.listen(PORT, () => console.log('server Ok'))


app.post(`/CurrentConfig`, (req, res) => {
    res.json(currentConfig)
})

