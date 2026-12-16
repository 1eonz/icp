var broadcastinfo = {
    interfaces: {
        startBroadCast: {
            header: "cloudICP.dispatch.broadcastinfo.startBroadCast(param)",
            params: {
                "text": "tts",
                "toNumber" : "8000,8001",
                callback: "function(data) {printLog(data);}"
            }
        },
        stopBroadCast: {
            header: "cloudICP.dispatch.broadcastinfo.stopBroadCast(param)",
            params: {
                "callGroup": "1",
                callback: "function(data) {printLog(data);}"
            }
        },
        getBroadCastList:{
            header: "cloudICP.dispatch.broadcastinfo.getBroadCastList(param)",
            params: {
                callback: "function(data) {printLog(data);}"
            }
        }
    }
}