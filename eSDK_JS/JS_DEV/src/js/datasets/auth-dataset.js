var auth = {
    interfaces: {
        unifiedLogin: {
            header: "cloudICP.dispatch.auth.unifiedLogin(param)",
            params: {
                user: '1042',
                password: '',
                force: 'false',
                accessip: '',  // ICP-D多外网IP映射功能: NAT映射IP地址，格式: ip:port
                callback: "function(data) {printLog(data);}"
            }
        },
        unifiedLogout: {
            header: "cloudICP.dispatch.auth.unifiedLogout(param)",
            params: {
                callback: "function(data) {printLog(data);}"
            }
        },
        unifiPasswordChange: {
            header: "cloudICP.dispatch.auth.unifiPasswordChange(param)",
            params: {
                "user": "",
                "newPassword": "",
                "oldPassword": "",
                callback: "function(data) {printLog(data);}"
            }
        },
        configSdkserverDNS: {
            header: "cloudICP.dispatch.auth.configSdkserverDNS(param)",
            params: {
                "mdcip": "3.3.6.132",
                callback: "function(data) {printLog(data);}"
            }
        },
    }
}