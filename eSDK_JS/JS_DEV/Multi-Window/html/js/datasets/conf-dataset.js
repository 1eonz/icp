var conf = {
    interfaces: {
        createConf: {
            header: "cloudICP.dispatch.conf.createConf(param)",
            params: {
                "isVideo": "true",
                "confRate": "",
                "fmt": "1080P",
                "playerContainerID": "playerDiv1",
                "memberInfos":[
                    {           
                        "number":"1212",           
                        "name":"1212",                   
                        "isCamera":"false",           
                        "isWatchOnly": "false",           
                        "h265": "false"     
                    }
                ],
                "cascadeNum": "1",
                "childNodeInfos": [
                    {
                        "casOrgId": "020",
                        "casOrgName": "市级",
                        "memberInfos": [
                            {
                                "Number": "12345",
                                "Name": "一号调度员",
                                "isMute": "true",
                                "isCamera": "true",
                                "DialingMode": "DialIn",
                                "h265": "false",
                                "isWatchOnly": "false"
                            }
                        ],
                        "childNodeInfos":[
                            {
                                "casOrgId":"030",
                                "casOrgName":"县级",
                                "memberInfos":[
                                    {
                                        "Number": "12345",
                                        "Name": "一号调度员",
                                        "isMute": "true",
                                        "isCamera": "true",
                                        "DialingMode": "DialIn",
                                        "h265": "false",
                                    }
                                ]
                
                            }
                        ],
                    }
                ],
                "windowInfo": {
                    "mode": "window",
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
        joinConf: {
            header: "cloudICP.dispatch.conf.joinConf(param)",
            params: {     
                "confId": "10080",     
                "fmt":"720P", 
                "unifiedAccessCode": "9000",     
                "passcode": "7878516",     
                "isVideo": "true",
                "playerContainerID": "playerDiv1",
                "windowInfo": {
                    "mode": "window",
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
        acceptAudioConf: {
            header: "cloudICP.dispatch.conf.acceptAudioConf(param)",
            params: {     
                "cid": "120",
                callback: "function() {printLog(data);}"
            }
        },
        acceptVideoConf: {
            header: "cloudICP.dispatch.conf.acceptVideoConf(param)",
            params: {     
                "cid": "120",
                "playerContainerID": "playerDiv1",
                "windowInfo": {
                    "mode": "window",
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
        rejectAudioConf: {
            header: "cloudICP.dispatch.conf.rejectAudioConf(param)",
            params: {     
                "cid": "120",
                callback: "function() {printLog(data);}"
            }
        },
        rejectVideoConf: {
            header: "cloudICP.dispatch.conf.rejectVideoConf(param)",
            params: {     
                "cid": "120",
                callback: "function() {printLog(data);}"
            }
        },
        exitAudioConf: {
            header: "cloudICP.dispatch.conf.exitAudioConf(param)",
            params: {     
                "cid": "120",
                callback: "function() {printLog(data);}"
            }
        },
        exitVideoConf: {
            header: "cloudICP.dispatch.conf.exitVideoConf(param)",
            params: {     
                "cid": "120",
                callback: "function() {printLog(data);}"
            }
        },
        exitVideoConf: {
            header: "cloudICP.dispatch.conf.exitVideoConf(param)",
            params: {     
                "cid": "120",
                callback: "function() {printLog(data);}"
            }
        },
        addConfMembers: {
            header: "cloudICP.dispatch.conf.addConfMembers(param)",
            params: {     
                "confId": "10080",     
                "memberInfos":[{           
                    "number":"1212",           
                    "name":"1212",                   
                    "isCamera":"false",           
                    "isWatchOnly": "false",           
                    "h265": "false"     
                }],
                callback: "function() {printLog(data);}"
            }
        },
        hangupConfMember: {
            header: "cloudICP.dispatch.conf.hangupConfMember(param)",
            params: {     
                "confId": "10080",     
                "memberInfo":{           
                    "number":"1212",               
                },
                callback: "function() {printLog(data);}"
            }
        },
        callConfMember: {
            header: "cloudICP.dispatch.conf.callConfMember(param)",
            params: {     
                "confId": "10080",     
                "memberInfo":{           
                    "number":"1212",             
                },
                callback: "function() {printLog(data);}"
            }
        },
        endConf: {
            header: "cloudICP.dispatch.conf.endConf(param)",
            params: {     
                "confId": "10080",     
                callback: "function() {printLog(data);}"
            }
        },
        closeConfMemberCamera: {
            header: "cloudICP.dispatch.conf.closeConfMemberCamera(param)",
            params: {     
                "confId": "10080",  
                "isMuteVideo": "false",
                "number": "10086",
                callback: "function() {printLog(data);}"
            }
        },
        muteConfMember: {
            header: "cloudICP.dispatch.conf.muteConfMember(param)",
            params: {     
                "confId": "10080",
                "isMute": "false",
                "isQuiet": "false",    
                "number": "10086",
                callback: "function() {printLog(data);}"
            }
        },
        muteConf: {
            header: "cloudICP.dispatch.conf.muteConf(param)",
            params: {     
                "confId": "10080",
                "isMute": "false",  
                "isQuiet": "false",   
                callback: "function() {printLog(data);}"
            }
        },
        holdConf: {
            header: "cloudICP.dispatch.conf.holdConf(param)",
            params: {
                "cid": "1",  
                callback: "function() {printLog(data);}"
            }
        },
        unholdConf: {
            header: "cloudICP.dispatch.conf.unholdConf(param)",
            params: {
                "cid": "1",  
                callback: "function() {printLog(data);}"
            }
        },
        watchConfMember: {
            header: "cloudICP.dispatch.conf.watchConfMember(param)",
            params: {     
                "confId": "10080",
                "number": "10086",     
                callback: "function() {printLog(data);}"
            }
        },
        watchMixPicture: {
            header: "cloudICP.dispatch.conf.watchMixPicture(param)",
            params: {     
                "confId": "10080",
                "mixPictureType" : "0",     
                "memberInfos":[{           
                    "number":"1212",     
                }], 
                callback: "function() {printLog(data);}"
            }
        },
        broadcastConfMember: {
            header: "cloudICP.dispatch.conf.broadcastConfMember(param)",
            params: {     
                "confId": "10080",
                "number": "10086",
                callback: "function() {printLog(data);}"
            }
        },
        broadcastMixPicture: {
            header: "cloudICP.dispatch.conf.broadcastMixPicture(param)",
            params: {     
                "confId": "10080",     
                "mixPictureType" : "0",     
                "memberInfos":[{           
                    "number":"1212",     
                }],
                callback: "function() {printLog(data);}"
            }
        },
        cancelBroadcastConfMember: {
            header: "cloudICP.dispatch.conf.cancelBroadcastConfMember(param)",
            params: {     
                "confId": "10080",
                "number": "10086",
                callback: "function() {printLog(data);}"
            }
        },
        cancelBroadcastMixPicture: {
            header: "cloudICP.dispatch.conf.cancelBroadcastMixPicture(param)",
            params: {     
                "confId": "10080",
                callback: "function() {printLog(data);}"
            }
        },
        startConfUploadWall: {
            header: "cloudICP.dispatch.conf.startConfUploadWall(param)",
            params: {     
                "confId" : "2440",  
                "number" : "10086",  
                "layerInfo": {
                    "xPos": "0",
                    "yPos": "0",
                    "width": "640",
                    "height": "480",
                    "decoder": "dec",
                    "termType": "dec_site",
                    "termName": "0",
                },
                callback: "function() {printLog(data);}"
            }
        },
        stopConfUploadWall: {
            header: "cloudICP.dispatch.conf.stopConfUploadWall(param)",
            params: {     
                "layerID": "",
                "owner": "",
                "termName": "",
                callback: "function() {printLog(data);}"
            }
        },
        queryConferenceList: {
            header: "cloudICP.dispatch.conf.queryConferenceList(param)",
            params: {
                "active": "true",
                callback: "function() {printLog(data);}"
            }
        },
        queryConferenceInfo: {
            header: "cloudICP.dispatch.conf.queryConferenceInfo(param)",
            params: {
                "confId": "",
                callback: "function() {printLog(data);}"
            }
        },
        queryConfListByAttendee: {
            header: "cloudICP.dispatch.conf.queryConfListByAttendee(param)",
            params: {
                "confID": "",
                "queryType": "",
                callback: "function() {printLog(data);}"
            }
        },
        queryRecordURLByConfID: {
            header: "cloudICP.dispatch.conf.queryRecordURLByConfID(param)",
            params: {     
                "confId":  "1044",  
                callback: "function() {printLog(data);}"
            }
        },
        queryVWallDisplayMatrixInfo: {
            header: "cloudICP.dispatch.conf.queryVWallDisplayMatrixInfo(param)",
            params: {     
                callback: "function() {printLog(data);}"
            }
        },
        queryConfWallInfo: {
            header: "cloudICP.dispatch.conf.queryConfWallInfo(param)",
            params: {     
                callback: "function() {printLog(data);}"
            }
        },
        setChairmanName: {
            header: "cloudICP.dispatch.conf.setChairmanName(param)",
            params: {     
                name: "test",
                callback: "function() {printLog(data);}"
            }
        },
		setSpokenMember:{
			header: "cloudICP.dispatch.conf.setSpokenMember(param)",
			params: {
                confId: "10088",
                member: "10086",
				isSpoken: "true",
                callback: "function() {printLog(data);}"
			}
        },
        delConfMember:{
			header: "cloudICP.dispatch.conf.delConfMember(param)",
			params: {
                confId: "10088",
                "memberInfo":{           
                    "number":"1212",             
                },
                callback: "function() {printLog(data);}"
			}
        },
        proxyFloorGroup:{
			header: "cloudICP.dispatch.conf.proxyFloorGroup(param)",
			params: {
                confId: "10088",
                member: "10086",
				operation: "0",
                callback: "function() {printLog(data);}"
			}
		},
        proxyFloorGateway:{
			header: "cloudICP.dispatch.conf.proxyFloorGateway(param)",
			params: {
                confId: "10088",
                member: "10086",
				operation: "0",
                callback: "function() {printLog(data);}"
			}
		},
		queryContinuousPresenceInfo:{
			header: "cloudICP.dispatch.conf.queryContinuousPresenceInfo(param)",
			params: {
                confId: "10088",
                callback: "function() {printLog(data);}"
			}
        },
        acceptApplyFloor:{
			header: "cloudICP.dispatch.conf.acceptApplyFloor(param)",
			params: {
                confId: "165",
                applier: "1008",
                callback: "function() {printLog(data);}"
			}
        },
        rejectApplyFloor:{
			header: "cloudICP.dispatch.conf.rejectApplyFloor(param)",
			params: {
                confId: "165",
                applier: "1008",
                callback: "function() {printLog(data);}"
			}
		},
        applyFloor:{
			header: "cloudICP.dispatch.conf.applyFloor(param)",
			params: {
                confId: "10080",
                applier: "1008",
                floorType: "1008",
                callback: "function() {printLog(data);}"
			}
        },
        setChairman: {
            header: "cloudICP.dispatch.conf.setChairman(param)",
            params: {
                confId: "13c95df6-d28c-4140-8e4e-c53031127bd5",
                applier: "1008",
                callback: "function() {printLog(data);}"
            }
        },
        prolongConfTime: {
            header: "cloudICP.dispatch.conf.prolongConfTime(param)",
            params: {
                confId: "13c95df6-d28c-4140-8e4e-c53031127bd5",
                extendTime: "120",
                callback: "function() {printLog(data);}"
            }
        },
        queryVDCAddressBook: {
            header: "cloudICP.dispatch.conf.queryVDCAddressBook(param)",
            params: {
                id: "1",
                page: "0",
                size: "50",
                keyword: "xyz",
                casOrgId: "1234abcd",
                callback: "function() {printLog(data);}"
            }
        },
        queryConfereeAddressBook: {
            header: "cloudICP.dispatch.conf.queryConfereeAddressBook(param)",
            params: {
                callback: "function() {printLog(data);}"
            }
        },
        lockVideoSource: {
            header: "cloudICP.dispatch.conf.lockVideoSource(param)",
            params: {
                confId: "13c95df6-d28c-4140-8e4e-c53031127bd5",
                memberInfos: 
                {
                    number: "10080",
                    isLock: "true"
                },
                callback: "function() {printLog(data);}"
            }
        },
        lockConf: {
            header: "cloudICP.dispatch.conf.lockConf(param)",
            params: {
                confId: "13c95df6-d28c-4140-8e4e-c53031127bd5",
                isLock: "true",
                callback: "function() {printLog(data);}"
            }
        },
        queryConferenceById: {
            header: "cloudICP.dispatch.conf.queryConferenceById(param)",
            params: {
                confCode: "80020202666666",
                callback: "function() {printLog(data);}"
            }
        },
        modConf: {
            header: "cloudICP.dispatch.conf.modConf(param)",
            params: {
                "confInfo": {
                    "isVideo": "false",
                    "confRate": "",
                    time: "2024-04-23 10:00:00 UTC",
                    timeZone: "8",
                    timeZoneName: "8",
                    confID: "10080"
                },
                "memberInfos":[
                    {           
                        "number":"1212",           
                        "name":"1212",                   
                        "isCamera":"false",           
                        "isWatchOnly": "false",           
                        "h265": "false"     
                    }
                ],
                callback: "function() {printLog(data);}"
            }
        },
        delConf: {
            header: "cloudICP.dispatch.conf.delConf(param)",
            params: {     
                "confId": "10080",     
                callback: "function() {printLog(data);}"
            }
        },
        queryCasConfInfos: {
            header: "cloudICP.dispatch.conf.queryCasConfInfos(param)",
            params: {
                "confId": "123",
                callback: "function() {printLog(data);}"
            }
        },
        queryOrgTree: {
            header: "cloudICP.dispatch.conf.queryOrgTree(param)",
            params: {
                "placeholder": "no param needed",
                callback: "function() {printLog(data);}"
            }
        },
        queryAreaOrgInfo: {
            header: "cloudICP.dispatch.conf.queryAreaOrgInfo(param)",
            params: {
                "queryType": "0",
                "casOrgId": "1111",
                "seqId": "123456789",
                callback: "function() {printLog(data);}"
            }
        },
        queryConfURL: {
            header: "cloudICP.dispatch.conf.queryConfURL(param)",
            params: {     
                "confId": "123",     
                callback: "function() {printLog(data);}"
            }
        },
        setTextTips: {
            header: "cloudICP.dispatch.conf.setTextTips(param)",
            params: {     
                "confId": "123", 
                "content": "你好，世界", // 设置的字幕或横幅内容
                "type": "0", // 类型：字幕（0），横幅（1），短消息（2），默认0
                "opType": "SET", // 操作类型，枚举 SAVE,SET,CANCEL
                "disPosition": "1", // 位置：顶部（1），中部（2），底部（3），默认1
                "displayType": "1", // 显示方式，默认从下向上
                callback: "function() {printLog(data);}"
            }
        }
    }
}
