var group = {
    interfaces: {
        addDynamicGroup: {
            header: "cloudICP.dispatch.group.addDynamicGroup(param)",
            params: {
                alias: "dynamic", 
                grpid: "0", 
                grouplist: [
                    {
                        isdn: "20001" 
                    }
                ], 
                maxperiod: "60", 
                priority: "15", 
                uelist: [ 
                    {
                        isdn: "1043"
                    }, 
                    {
                        isdn: "1044"
                    }
                ],
                callback: "function() {printLog(data);}"
            }
        },
        deleteDynamicGroup: {
            header: "cloudICP.dispatch.group.deleteDynamicGroup(param)",
            params: {
                grpid: '65534',
                callback: "function() {printLog(data);}"
            }
        },
        modifyDynamicGroup: {
            header: "cloudICP.dispatch.group.modifyDynamicGroup(param)",
            params: {
                grpid: "0", 
                addlist: [
                    {
                        "isdn": "1042" 
                    }
                ], 
                dellist: [ 
                    {
                        "isdn": "1043"
                    }, 
                    {
                        "isdn": "1044"
                    }
                ],
                callback: "function() {printLog(data);}"
            }
        },
        queryDynamicGroup: {
            header: "cloudICP.dispatch.query.queryDynamicGroup(param)",
            params:{
                callback: "function() {printLog(data);}"
            }
        },
        addPatchGroup: {
            header: "cloudICP.dispatch.group.addPatchGroup(param)",
            params:{
                name: "0",
                callback: "function() {printLog(data);}"
            }
        },
        deletePatchGroup: {
            header: "cloudICP.dispatch.group.deletePatchGroup(param)",
            params: {
                grpid: "65534",
                callback: "function() {printLog(data);}"
            }
        },
        addPatchGroupMember: {
            header: "cloudICP.dispatch.group.addPatchGroupMember(param)",
            params: {
                grpid: "65517",
                memberlist: [
                    {
                        isdn: "2001"
                    }
                ],
                callback: "function() {printLog(data);}"
            }
        },
        deletePatchGroupMember: {
            header: "cloudICP.dispatch.group.deletePatchGroupMember(param)",
            params: {
                grpid: "65517",
                memberlist: [
                    {
                        isdn: "2001"
                    }
                ],
                callback: "function() {printLog(data);}"
            }
        },
          queryPatchGroup: {
            header: "cloudICP.dispatch.query.queryPatchGroup(param)",
            params:{
                callback: "function() {printLog(data);}"
            }
        },
        queryPatchGroupMembers: {
            header: "cloudICP.dispatch.query.queryPatchGroupMembers(param)",
            params:{
                grpid: "2001",
                callback: "function() {printLog(data);}"
            }
        },
        subscribeTalkingGroup: {
            header: "cloudICP.dispatch.group.subscribeTalkingGroup(param)",
            params:{
                "grpid": "2001",
                callback: "function() {printLog(data);}"
            }
        },
        unsubscribeTalkingGroup: {
            header: "cloudICP.dispatch.group.unsubscribeTalkingGroup(param)",
            params:{
                "grpid": "2001",
                callback: "function() {printLog(data);}"
            }
        },
        joinTalkingGroup: {
            header: "cloudICP.dispatch.group.joinTalkingGroup(param)",
            params:{
                "grpid": "2001",
                callback: "function() {printLog(data);}"
            }
        },
        subjoinTalkingGroup: {
            header: "cloudICP.dispatch.group.subjoinTalkingGroup(param)",
            params:{
                "grpid": "2001",
                callback: "function() {printLog(data);}"
            }
        },
        pttTalkingGroup: {
            header: "cloudICP.dispatch.group.pttTalkingGroup(param)",
            params:{
                "grpid": "2001",
                callback: "function() {printLog(data);}"
            }
        },
        pttreleaseTalkingGroup: {
            header: "cloudICP.dispatch.group.pttreleaseTalkingGroup(param)",
            params:{
                "grpid": "2001",
                callback: "function() {printLog(data);}"
            }
        },
        leaveTalkingGroup: {
            header: "cloudICP.dispatch.group.leaveTalkingGroup(param)",
            params:{
                "cid": "0",
                callback: "function() {printLog(data);}"
            }
        },
        pttTalkingGroupEmergencyCall: {
            header: "cloudICP.dispatch.group.pttTalkingGroupEmergencyCall(param)",
            params:{
                "grpid": "2001",
                callback: "function() {printLog(data);}"
            }
        },
        breakoffTalkingGroup: {
            header: "cloudICP.dispatch.group.breakoffTalkingGroup(param)",
            params:{
                "grpid": "2001",
                callback: "function() {printLog(data);}"
            }
        },
        addTalkingGroupTempUser: {
            header: "cloudICP.dispatch.group.addTalkingGroupTempUser(param)",
            params:{
                "userid": "10086",
                "grpid": "2001",
                callback: "function() {printLog(data);}"
            }
        },
		breakinTalkingGroup: {
            header: "cloudICP.dispatch.group.breakinTalkingGroup(param)",
            params:{
                "grpid": "20001",
                callback: "function() {printLog(data);}"
            }
        },
        getPDTGroupInfo: {
            header: "cloudICP.dispatch.group.getPDTGroupInfo(param)",
            params:{
                "userid": "1001",
                "operation": "0",
                callback: "function() {printLog(data);}"
            }
        },
        setListenGroup: {
            header: "cloudICP.dispatch.group.setListenGroup(param)",
            params:{
                "grpid": "1111",
                "operation": "0",
                callback: "function() {printLog(data);}"
            }
        },
    }
}