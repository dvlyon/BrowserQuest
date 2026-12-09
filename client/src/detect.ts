
const Detect = {
    userAgentContains(string: string): boolean {
        return navigator.userAgent.indexOf(string) != -1;
    },

    isTablet(screenWidth: number): boolean {
        if(screenWidth > 640) {
            if((Detect.userAgentContains('Android') && Detect.userAgentContains('Firefox'))
            || Detect.userAgentContains('Mobile')) {
                return true;
            }
        }
        return false;
    },

    isWindows(): boolean {
        return Detect.userAgentContains('Windows');
    }
};

export default Detect;
