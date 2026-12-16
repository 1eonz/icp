// 视频点呼 视频监控接通
cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnCallConnect", "callback": function(data){
    if ( data["rsp"] == "3003" || data["rsp"] == "3006") {
        var date = new Date();
        let play = false;

        if (cloudICP.config["mode"] != "plugins") {
            printLog(data, true);
            return;
        }

    	var user = cloudICP.userInfo["isdn"];
        var peerUser = data["value"]["callee"];
        if ( user == peerUser) {
            peerUser = data["value"]["caller"];
        }
		
        for (let i = 1; i <= 15; ++i) {
            let keyId = "plugin" + i;
            if (localStorage.getItem(keyId) == undefined){
                window.localStorage.setItem(keyId,JSON.stringify({
                    key:keyId, 
                    isdn: peerUser, 
                    cid: data["value"]["cid"], 
                    status: "start", 
                    type: "video",
                    time: date.getTime()
                }));
                play = true;
                break;
            }
        }
        if (play == false) {
            console.log("error: cannot find available video");
        }
    }
    printLog(data, true);
}});

// 对端视频挂断
cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnCallRelease", "callback": function(data){
    if ( data["rsp"] == "3008") {

        if (cloudICP.config["mode"] != "plugins") {
            printLog(data, true);
            return ;
        }

        let play = false;
        for (let i = 1; i <= 15; ++i) {
            let keyId = "plugin" + i;
            if (localStorage.getItem(keyId) != undefined){
                let body = JSON.parse(localStorage.getItem(keyId));
                if (body && body["cid"] == data["value"]["cid"]) {
                    var date = new Date();
                    body["status"] = "stop";
                    body["time"] = date.getTime();
                    window.localStorage.setItem(keyId,JSON.stringify(body));
                    play = true;

                    window.localStorage.removeItem(keyId);
                    break;
                }
            }
        }
        if (play == false) {
            console.log("OnCallRelease error: cannot find available video");
        }
    }
    printLog(data, true);
}});

// 会议接通
cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfConnect", "callback": function(data){
    if ( data["rsp"] == "3003" || data["rsp"] == "3006") {
        var date = new Date();
        let play = false;
        
        if (cloudICP.config["mode"] != "plugins") {
            printLog(data, true);
            return;
        }

    	var user = cloudICP.userInfo["isdn"];
        var peerUser = data["value"]["callee"];
        if ( user == peerUser) {
            peerUser = data["value"]["caller"];
        }
		
        for (let i = 1; i <= 15; ++i) {
            let keyId = "plugin" + i;
            if (localStorage.getItem(keyId) == undefined){
                window.localStorage.setItem(keyId,JSON.stringify({
                    key:keyId, 
                    isdn: peerUser, 
                    cid: data["value"]["cid"], 
                    status: "start", 
                    type: "conf",
                    confId: data["value"]["confId"], 
                    time: date.getTime()
                }));
                play = true;
                break;
            }
        }
        if (play == false) {
            console.log("error: cannot find available video");
        }
    }
    printLog(data, true);
}});

cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfRelease", "callback": function(data){
    if ( data["rsp"] == "3008" ) {

        if (cloudICP.config["mode"] != "plugins") {
            printLog(data, true);
            return ;
        }

        let play = false;
        for (let i = 1; i <= 15; ++i) {
            let keyId = "plugin" + i;
            if (localStorage.getItem(keyId) != undefined){
                let body = JSON.parse(localStorage.getItem(keyId));
                if (body && body["cid"] == data["value"]["cid"]) {
                    var date = new Date();
                    body["status"] = "stop";
                    body["time"] = date.getTime();
                    window.localStorage.setItem(keyId,JSON.stringify(body));
                    play = true;
                    window.localStorage.removeItem(keyId);
                    break;
                }
            }
        }
        if (play == false) {
            console.log("OnConfRelease error: cannot find available video");
        }
    }
    printLog(data, true);
}});


window.onstorage = (e) => {
    if (e.newValue == null) return;
    console.log(e);
    var body = JSON.parse(window.localStorage[e.key]);
    if (e.key == 'message') {
        if (body['cmd'] == 'capture') {
            cloudICP.dispatch.device.snapshot({
                cid: body["cid"],
                SnapshotPath: "d:/1126_1.bmp",
                SnapshotFormat: "bmp",
                callback: function(data) {
                    console.log("snapshot rsp: " + data["rsp"]);
                }
            })
        }

        if (body['cmd'] == 'startLocalRecord') {
            cloudICP.dispatch.device.startLocalRecord({
                cid: body["cid"],
                Type: 3,
                autoDelete:true,
                callback: function(data) {
                    console.log("startLocalRecord rsp: " + data["rsp"]);
                }
            })
        }

         if (body['cmd'] == 'stopLocalRecord') {
            cloudICP.dispatch.device.stopLocalRecord({
                cid: body["cid"],
                callback: function(data) {
                    console.log("stopLocalRecord rsp: " + data["rsp"]);
                }
            })
        }
        return;
    }

    if (body && body["status"] == "stop") {
        if (body["type"] == "video") {
            cloudICP.dispatch.video.release({
                cid: body["cid"],
                callback: function(data) {
                    if (data["rsp"] == 0) {
                        console.log("remove key: " + e.key);
                        window.localStorage.removeItem(e.key);
                    }
                }
            })
        }

        if (body["type"] == "conf") {
            cloudICP.dispatch.conf.exitVideoConf({
                cid: body["cid"],
                callback: function(data) {
                    if (data["rsp"] == 0) {
                        console.log("remove key: " + e.key);
                        window.localStorage.removeItem(e.key);
                    }
                }
            })
   
            cloudICP.dispatch.conf.endConf({
                "confId": body["confId"],
                 callback: function(data) {
                     if (data["rsp"] == 0) {
                         console.log("remove key: " + e.key);
                     }
                 }
            })

        }
    }

   
}

// window.onload = function(){
//     var urlStr = window.location.href.toString();
//     urlStr = urlStr.replace("index.html", "video.html");
//     window.open(urlStr, '_blank');
// };

window.onbeforeunload = function(){
    localStorage.clear();       
};
