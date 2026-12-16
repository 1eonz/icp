var device = {
    interfaces: {
        getSoundDevice: {
            header: "cloudICP.dispatch.device.getSoundDevice(param)",
            params: {
                callback: "function() {printLog(data);}"
            }
        },
        getVolume: {
            header: "cloudICP.dispatch.device.getVolume(param)",
            params: {
                cid: "10",
                callback: "function() {printLog(data);}"
            }
        },
        setVolume: {
            header: "cloudICP.dispatch.device.setVolume(param)",
            params: {
                cid: "-1",
                volume: "50",
                callback: "function() {printLog(data);}"
            }
        },
        setRingVolume: {
            header: "cloudICP.dispatch.device.setRingVolume(param)",
            params: {
                volume: "40",
                callback: "function() {printLog(data);}"
            }
        },
        muteSpeaker: {
            header: "cloudICP.dispatch.device.muteSpeaker(param)",
            params: {
                cid: "-1",
                callback: "function() {printLog(data);}"
            }
        },
        unmuteSpeaker: {
            header: "cloudICP.dispatch.device.unmuteSpeaker(param)",
            params: {
                cid: "-1",
                callback: "function() {printLog(data);}"
            }
        },
        muteGroup: {
            header: "cloudICP.dispatch.device.muteGroup(param)",
            params: {
                grpid: "-1",
                callback: "function() {printLog(data);}"
            }
        },
        unmuteGroup: {
            header: "cloudICP.dispatch.device.unmuteGroup(param)",
            params: {
                grpid: "-1",
                callback: "function() {printLog(data);}"
            }
        },
        setGroupVolume: {
            header: "cloudICP.dispatch.device.setGroupVolume(param)",
            params: {
                grpid: "-1",
                volume: "50",
                callback: "function() {printLog(data);}"
            }
        },
        muteMic: {
            header:"cloudICP.dispatch.device.muteMic(param)",
            params:{
                cid: "-1",
                callback:"function() {printLog(data);}"
            }
        },
        unmuteMic:{
            header:"cloudICP.dispatch.device.unmuteMic(param)",
            params:{
                cid: "-1",
                callback:"function() {printLog(data);}"
            }
        },
        querySoundDevice: {
            header: "cloudICP.dispatch.device.querySoundDevice(param)",
            params: {
                callback: "function() {printLog(data);}"
            }
        },
        assignSoundDevice: {
            header: "cloudICP.dispatch.device.assignSoundDevice(param)",
            params: {
                "cid": "1",    
                "number": "10086",    
                "outputDev": "aaa",    
                "inputDev": "bbbb",
                callback: "function() {printLog(data);}"
            }
        },
        sendDTMF: {
            header: "cloudICP.dispatch.device.sendDTMF(param)",
            params: {
                cid: "1044",
                function : "1",
                callback: "function() {printLog(data);}"
            }
        },
        queryCameraAbility: {
            header: "cloudICP.dispatch.device.queryCameraAbility(param)",
            params: {
                callback: "function() {printLog(data);}"
            }
        },
        stopPlayTone: {
            header: "cloudICP.dispatch.device.stopPlayTone(param)",
            params: {
                cid: "1044",
                callback: "function() {printLog(data);}"
            }
        },
        getVersion: {
            header: "cloudICP.dispatch.device.getVersion(param)",
            params: {
                callback: "function() {printLog(data);}"
            }
        },
        initMRS: {
            header: "cloudICP.dispatch.device.initMRS(param)",
            params: {
                "mrsIp": "10.1.1.1",
                callback: "function() {printLog(data);}"
            }
        },
        forceInitMSP: {
            header: "cloudICP.dispatch.device.forceInitMSP(param)",
            params: {
                callback: "function() {printLog(data);}"
            }
        },
        hideVideoWindow: {
            header: "cloudICP.dispatch.device.hideVideoWindow(param)",
            params: {
                "cid": "12",
                callback: "function() {printLog(data);}"
            }
        },
        windowOnTop: {
            header: "cloudICP.dispatch.device.windowOnTop(param)",
            params: {
                "cid": "12",
                "isOnTop": true,
                callback: "function() {printLog(data);}"
            }
        },
        windowDragEnable: {
            header: "cloudICP.dispatch.device.windowDragEnable(param)",
            params: {
                "cid": "12",
                "isDrag": true,
                callback: "function() {printLog(data);}"
            }
        },
        showWindowBorder: {
            header: "cloudICP.dispatch.device.showWindowBorder(param)",
            params: {
                "resID": 12,
                "border": 0,
                callback: "function() {printLog(data);}"
            }
        },
        setWindowInfo: {
            header: "cloudICP.dispatch.device.setWindowInfo(param)",
            params: {
                "cid": "12",
                "windowInfo": {
                    "width": "400",
                    "height": "400",
                    "posX": "0",
                    "posY": "0"
                },
                callback: "function() {printLog(data);}"
            }
        },
        getResolution: {
            header: "cloudICP.dispatch.device.getResolution(param)",
            params: {
                callback: "function() {printLog(data);}"
            }
        },
        setLocalRecordParam: {
            header: "cloudICP.dispatch.device.setLocalRecordParam(param)",
            params: {
                "localRecordPath": "",
                "localRecordMinDiskCap":5,
                callback: "function() {printLog(data);}"
            }
        },
        startLocalRecord: {
            header: "cloudICP.dispatch.device.startLocalRecord(param)",
            params: {
                "cid": "12",
                "Type": "1",
                "autoDelete":true,
                callback: "function() {printLog(data);}"
            }
        },
        stopLocalRecord: {
            header: "cloudICP.dispatch.device.stopLocalRecord(param)",
            params: {
                "cid": "12",
                callback: "function() {printLog(data);}"
            }
        },
        createWindow: {
            header: "cloudICP.dispatch.device.createWindow(param)",
            params: {
                "windowInfo": {
					"hide": false,
					"enableDrag": true,
                    "showToolbar": 1,
                    "buttonIDs": 0,
                    "posX": 400,
                    "posY": 400,
                    "width": 640,
                    "height": 480
                },
                callback: "function() {printLog(data);}"
            }
        },
        destroyWindow: {
            header: "cloudICP.dispatch.device.destroyWindow(param)",
            params: {
                "userWindowId": 2000000001,
                callback: "function() {printLog(data);}"
            }
        },        
        ringType: {
            header: "cloudICP.dispatch.device.ringType(param)",
            params: {
                "ringType": "0",
                callback: "function() {printLog(data);}"
            }
        },
        setLinkedPhone: {
            header: "cloudICP.dispatch.device.setLinkedPhone(param)",
            params: {
                "phoneIsdn": "61731",
                "linkMode": "0",
                "autoAnswer": "1",
                callback: "function() {printLog(data);}"
            }
        },
        startWindowShare: {
            header: "cloudICP.dispatch.device.startWindowShare(param)",
            params: {
                "cid": "12",
                "windowName": "desktop1",
                callback: "function() {printLog(data);}"
            }
        },
        stopWindowShare: {
            header: "cloudICP.dispatch.device.stopWindowShare(param)",
            params: {
                "cid": "12",
                callback: "function() {printLog(data);}"
            }
        },
        checkMSPIsInstall: {
            header: "cloudICP.dispatch.device.checkMSPIsInstall(param)",
            params: {
                "mdcip": "10.160.158.138",
                callback: "function() {printLog(data);}"
            }
        },
        setMediaMode: {
            header: "cloudICP.dispatch.device.setMediaMode(param)",
            params: {
				"cid": "6",
                "type": "0",
                "switch": "0",
                "bitDepth": 16,
                callback: "function() {printLog(data);}"
            }
        },
        wavTransferPcm: {
            header: "cloudICP.dispatch.device.wavTransferPcm(param)",
            params: {
                "fileDir": "D:\\\\input.wav",
                "Big": false,
                "switch": "0",
                callback: "function() {printLog(data);}"
            }
        },
        UpgradeMspVersion: {
            header: "cloudICP.dispatch.device.UpgradeMspVersion(param)",
            params: {
				"downloadUrl": "https://sdkserver.cloudicp.huawei.com:8010/022.650.020/msp_022.650.020_x64.zip",
                callback: "function() {printLog(data);}"
            }
        },
        ChangeLanguage: {
            header: "cloudICP.dispatch.device.ChangeLanguage(param)",
            params: {
				"language": "chinese",
                callback: "function() {printLog(data);}"
            }
        },
        subscribeEvent: {
            header: "cloudICP.dispatch.device.subscribeEvent(param)",
            params: {
                "dstTabPageId": "",
                "eventList": [
                    "OnDialInRinging",
                    "OnConfDialInRinging",
                    "OnConnectProceeding",
                    "OnCallConnect",
                    "OnConfConnect",
                    "OnCallRelease",
                    "OnConfRelease",
                    "OnDialOutRinging",
                    "OnDialOutFailure"
                ],
                callback: "function() {printLog(data);}"
            }
        },
        deSubscribeEvent: {
            header: "cloudICP.dispatch.device.deSubscribeEvent(param)",
            params: {
                "dstTabPageId": "",
                "eventList": [
                    "OnDialInRinging",
                    "OnConfDialInRinging",
                    "OnConnectProceeding",
                    "OnCallConnect",
                    "OnCallRelease",
                    "OnConfRelease",
                    "OnDialOutRinging",
                    "OnDialOutFailure"
                ],
                callback: "function() {printLog(data);}"
            }
        },
    }
}