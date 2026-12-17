var video = {
    interfaces: {
        monitorVideo: {
            header: "cloudICP.dispatch.video.monitorVideo(param)",
            params: {
                "to": "1363001",
                "playerContainerID": "playerDiv1",
                "monitorParam": {
                    "fmt": "1080P",
                    "mute": "0",
                    "confirm": "0",
                    "camera": "0",
                    "videooffer": "3",
                    "mode": "wssflow",
                    "showToolbar": 1,
                    "buttonIDs": 7,
                    "posX": 400,
                    "posY": 400,
                    "width": 480,
                    "height": 284,
                    "hide": false,
                    "enableDrag": true,
                    "videoResizeMode": 0
                },
                callback: "function() {printLog(data);}"
            }
        },
        dialVideo: {
            header: "cloudICP.dispatch.video.dialVideo(param)",
            params: {
                "to": "1362014",
                "playerContainerID": "playerDiv1",
                "dialVideoParam":{ 
                    "fmt": "720P",
                    "mode": "wssflow",
                    "showToolbar": 1,
                    "buttonIDs": 0,
                    "posX": 400,
                    "posY": 400,
                    "width": 640,
                    "height": 480,
                    "videoResizeMode": 0
               },
                callback: "function() {printLog(data);}"
            }
        },
        answer: {
            header: "cloudICP.dispatch.video.answer(param)",
            params: {
                "cid": "12",
                "playerContainerID": "playerDiv1",
                "windowInfo": {
                    "mode": "wssflow",
                    "showToolbar": 1,
                    "buttonIDs": 0,
                    "posX": 400,
                    "posY": 400,
                    "width": 640,
                    "height": 480,
                    "videoResizeMode": 0
                },
                callback: "function() {printLog(data);}"
            }
        },
        reject: {
            header: "cloudICP.dispatch.video.reject(param)",
            params: {
                "cid": "12",     
                callback: "function() {printLog(data);}"
            }
        },
        release: {
            header: "cloudICP.dispatch.video.release(param)",
            params: {
               "cid": "12",  
                callback: "function() {printLog(data);}"
            }
        },
        dispatchVideo: {
            header: "cloudICP.dispatch.video.dispatchVideo(param)",
            params: {
                "src": "4016",
                "fmt": "720P",
                "dest":[ 
                    { 
                        "isdn": "1042"
                    }, 
                    { 
                        "isdn": "1043"
                    }, 
                ], 
                "destGroups":[ 
                    { 
                        "isdn": "4001"
                    }, 
                    { 
                        "isdn": "4002"
                    }, 
                ],    
                callback: "function() {printLog(data);}"
            }
        },
        videoPoll: {
            header: "cloudICP.dispatch.video.videoPoll(param)",
            params: {
                callback: "function() {printLog(data);}"
            }
        },
        cancelVideoDispatch: {
            header: "cloudICP.dispatch.video.cancelVideoDispatch(param)",
            params: {
                "src": "4016", 
                "dest": "1212",      
                "destGroup": "4001", 
                callback: "function() {printLog(data);}"
            }
        },
        startVideoUploadWall: {
            header: "cloudICP.dispatch.video.startVideoUploadWall(param)",
            params: {
                "src": "4016", 
                "channel": "70006",      
                callback: "function() {printLog(data);}"
            }
        },
        stopVideoUploadWall: {
            header: "cloudICP.dispatch.video.stopVideoUploadWall(param)",
            params: {
                "src": "4016",
                "channel": "70006",
                callback: "function() {printLog(data);}"
            }
        },
        ptzctrlCamera: {
            header: "cloudICP.dispatch.video.ptzctrlCamera(param)",
            params: {
                "to": "12", 
                "act": "1",
                "value": "5",
                "body": "1280,720,1000,600,100,50",
                callback: "function() {printLog(data);}"
            }
        },
        rotate: {
            header: "cloudICP.dispatch.video.rotate(param)",
            params: {
                "cid": "12", 
                "direction": "1",
                callback: "function() {printLog(data);}"
            }
        },
        queryVideoInfo: {
            header: "cloudICP.dispatch.video.queryVideoInfo(param)",
            params: {
                "cid": "12", 
                callback: "function() {printLog(data);}"
            }
        },
        switchWindow: {
            header: "cloudICP.dispatch.video.switchWindow",
            params: {
                callback: "function() {printLog(data);}"
			}
        },
        setVideoWindowMode: {
            header: "cloudICP.dispatch.video.setVideoWindowMode(param)",
            params: {
                "cid": "12", 
                "mode": "1",
                callback: "function() {printLog(data);}"
            }
        },
    }
}
