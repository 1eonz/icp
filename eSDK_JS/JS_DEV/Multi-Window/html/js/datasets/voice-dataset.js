var voice = {
    interfaces: {
        dial: {
            header: "cloudICP.dispatch.voice.dial(param)",
            params: {
                "to": "1362014",
                "Answer-Mode": "1",     
                callback: "function() {printLog(data);}"
            }
        },
        answer: {
            header: "cloudICP.dispatch.voice.answer(param)",
            params: {
                "cid": "13",  
                callback: "function() {printLog(data);}"
            }
        },
        reject: {
            header: "cloudICP.dispatch.voice.reject(param)",
            params: {
                "cid": "13",     
                callback: "function() {printLog(data);}"
            }
        },
        release: {
            header: "cloudICP.dispatch.voice.release(param)",
            params: {
                "cid": "13",     
                callback: "function() {printLog(data);}"
            }
        },
        intercept: {
            header: "cloudICP.dispatch.voice.intercept(param)",
            params: {
                "to": "10087",     
                callback: "function() {printLog(data);}"
            }
        },
        hold: {
            header: "cloudICP.dispatch.voice.hold(param)",
            params: {
                "cid": "1",  
                callback: "function() {printLog(data);}"
            }
        },
        unhold: {
            header: "cloudICP.dispatch.voice.unhold(param)",
            params: {
                "cid": "1",  
                callback: "function() {printLog(data);}"
            }
        },
        transfer: {
            header: "cloudICP.dispatch.voice.transfer(param)",
            params: {
               "to": "1043",
                "speaker": "1044",      
                callback: "function() {printLog(data);}"
            }
        },
        cancelTransfer: {
            header: "cloudICP.dispatch.voice.cancelTransfer(param)",
            params: {
                "to": "1043",
                "speaker": "1044",       
                callback: "function() {printLog(data);}"
            }
        },
        breakOff: {
            header: "cloudICP.dispatch.voice.breakOff(param)",
            params: {
                "to": "1043",      
                callback: "function() {printLog(data);}"
            }
        },
        halfDial: {
            header: "cloudICP.dispatch.voice.halfDial(param)",
            params: {
                "to": "1043",        
                callback: "function() {printLog(data);}"
            }
        },
        releaseHalfDial: {
            header: "cloudICP.dispatch.voice.releaseHalfDial(param)",
            params: {
                "cid": "12",   
                callback: "function() {printLog(data);}"
            }
        },
        closeHalfDial: {
            header: "cloudICP.dispatch.voice.closeHalfDial(param)",
            params: {
                "cid": "12",   
                callback: "function() {printLog(data);}"
            }
        },
        discreetListen: {
            header: "cloudICP.dispatch.voice.discreetListen(param)",
            params: {
                "opType" : "start",
                "to": "1043",     
                callback: "function() {printLog(data);}"
            }
        },
        ambienceListen: {
            header: "cloudICP.dispatch.voice.ambienceListen(param)",
            params: {
                "to": "12",     
                callback: "function() {printLog(data);}"
            }
        },
        subscribeUserStatus: {
            header: "cloudICP.dispatch.voice.subscribeUserStatus(param)",
            params: {
                "reslist": [ 
                        {"isdn": "1043"}, 
                        {"isdn": "1044"}
                ],             
                callback: "function() {printLog(data);}"
            }
        },
        unsubscribeUserStatus: {
            header: "cloudICP.dispatch.voice.unsubscribeUserStatus(param)",
            params: {
                "reslist": [         
                    {"isdn": "1043"}, 
                    {"isdn": "1044"}
                ],
                callback: "function() {printLog(data);}"
            }
        },
        dialout: {
            header: "cloudICP.dispatch.voice.dialout(param)",
            params: {
                "to": "1044",
                callback: "function() {printLog(data);}"
            }
        },
        releaseDialout: {
            header: "cloudICP.dispatch.voice.releaseDialout(param)",
            params: {
                "cid": "13",
                callback: "function() {printLog(data);}"
            }
        },
        voiceBroadcast: {
            header: "cloudICP.dispatch.voice.voiceBroadcast(param)",
            params: {
                "to": "1008",
                "audioFile": "./audio/cn/403.wav",
                callback: "function() {printLog(data);}"
            }
        },
        speech2Text: {
            header: "cloudICP.dispatch.voice.speech2Text(param)",
            params: {
                "id": "1",      // 语音识别唯一标识
                "audio": "base64_encoded_audio...", // base64编码的PCM音频
                "format":"1",
                "seq":"0", // 语音分片的序号，序号从 0 开始。
                "end":"1", // 是否为最后一片，最后一片语音片为 1，其余为 0。
                "param": {             // 可选参数
                    "filterDirty": "0",
                    "filterModal": "0",
                    "filterPunc": "0",
                    "convertNumMode": "1",
                    "wordInfo": "1",
                    "customizationId": "model_123"
                },
                callback: "function() {printLog(data);}" // 结果回调
            }
        }
    }
}