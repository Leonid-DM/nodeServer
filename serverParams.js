


class sshConfig {
    serverAddres = "";
    login = "";
    password = "";
    rootFolder = "";
    serverPort = "";
    paramsInserted = false;
    fillParams(adr, log, pass, folder, port) {
        this.serverAddres=adr,
        this.login=log,
        this.password=pass,
        this.rootFolder =folder,
        this.serverPort = port,
        this.paramsInserted = true;
    }
    getCurrentConfig() {
        return this
    }
}
const currentConfig = new sshConfig()
export default currentConfig
