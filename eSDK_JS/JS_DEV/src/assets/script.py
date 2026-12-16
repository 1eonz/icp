import xml.etree.ElementTree as ET
import re
root = ET.parse('whtdata0.xml').getroot()

cnJsonDic = {
    "body-text": {
        "i18n-input": "输入",
        "i18n-response": "输出",
        "i18n-log": "日志",
        'i18n-send': "发送",
        'i18n-reset': "重置"
    },
    "menu": {
        
    }
}
enJsonDic = {
    "body-text": {
        "i18n-input": "Input",
        "i18n-response": "Response",
        "i18n-log": "Log",
        'i18n-send': "Send",
        'i18n-reset': "Reset"
    },
    "menu": {
        
    }
}


for ite in root.iter('book'):
    if ite.get('name') == 'CloudICP（设备服务基本接口）':
        for ite2 in ite.findall('book'):
            cnJsonDic["menu"][ite2.get('name')] = {'gName': ite2.get('name'), 'item': {'name': [], 'url': []}}
            enJsonDic["menu"][ite2.get('name')] = {'gName': "null", 'item': {'name': [], 'url': []}}
            for ite3 in ite2.findall('item'):
                findNames = [x for x in re.split('（|）|\(|\)', ite3.get('name')) if x][:2]
                cnJsonDic["menu"][ite2.get('name')]['item']['name'].append(ite3.get('name'))
                enJsonDic["menu"][ite2.get('name')]['item']['name'].append(findNames[0] if len(findNames) == 2 else 'null')

                cnJsonDic["menu"][ite2.get('name')]['item']['url'].append(ite3.get('url'))
                enJsonDic["menu"][ite2.get('name')]['item']['url'].append(ite3.get('url'))
        break

import json
with open('dataset.cn.json', 'w', encoding='utf-8') as outfile:
    json.dump(cnJsonDic, outfile, sort_keys=True, indent=4, separators=(',', ': '),ensure_ascii=False)
with open('dataset.en.json', 'w', encoding='utf-8') as outfile:
    json.dump(enJsonDic, outfile, sort_keys=True, indent=4, separators=(',', ': '),ensure_ascii=False)