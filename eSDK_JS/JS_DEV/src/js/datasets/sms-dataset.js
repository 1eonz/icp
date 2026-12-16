var sms = {
    interfaces: {
        sendDispSMS: {
            header: "cloudICP.dispatch.sms.sendDispSMS(param)",
            params: {
                msgid: "",
                dest: "1044",
                content: "nihao!!!!!",
				locationshare: "121.47;31.23;10;shanghai",
                callback: "function(data) {printLog(data);}"
            }
        },
        sendDispMMS: {
            header: "cloudICP.dispatch.sms.sendDispMMS(param)",
            params: {
                    "dest": [
                        { "isdn": "3007", "msgid": "1562402131549" }, { "isdn": "3006", "msgid": "1562402162434" }
                    ],
                    "audioinfo":"2000",
                    "audiocontent":"base64 audio bit stream",
                    "attach_thumb": "nihao!!!!!",
                    "attach": "test.txt",
                    "original_image": "0",
                    "callback": "function(data) {printLog(data);}"
            }
        }
    }
}