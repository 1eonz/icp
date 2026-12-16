voice = $.extend(voice, {
    loginToMDC: function(params) {
        cloudICP.dispatch.auth.loginToMDC(params);
    },
    
});