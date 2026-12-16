var auth = {
    interfaces: {
        unifiedLogin: {
            header: "cloudICP.dispatch.auth.unifiedLogin(param)",
            params: {
                user: '1042',
                password: '',
                force: 'false',
                callback: "function() {printLog(data);}"
            }
        },
        unifiedLogout: {
            header: "cloudICP.dispatch.auth.unifiedLogout(param)",
            params: {
                callback: "function() {printLog(data);}"
            }
        },
        unifiPasswordChange: {
            header: "cloudICP.dispatch.auth.unifiPasswordChange(param)",
            params: {
                "user": "",
                "newPassword": "",
                "oldPassword": "",
                callback: "function() {printLog(data);}"
            }
        },
        configSdkserverDNS: {
            header: "cloudICP.dispatch.auth.configSdkserverDNS(param)",
            params: {
                "mdcip": "148.148.16.153",
                "checkDNS": true,
                callback: "function() {printLog(data);}"
            }
        },
    }
}