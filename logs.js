
 class Logger {
    constructor() {
        this.logs = []
    }
    addlog(row) {
        this.logs.push(row)
    }
    getlog() {
        return this.logs
    }
}
export default Logger
/*
const loggerInstance = new Logger()
export default loggerInstance
*/