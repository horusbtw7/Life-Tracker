const status=JSON.parse(Phone.status());
if(!status.exact||!status.alarmAllowed)throw Error('Permission state '+JSON.stringify(status));
Phone.setAlarmVolume(Math.max(1,status.alarmVolume));
if(!Phone.setAlarmBlur(17)||Phone.alarmBlur()!==17)throw Error('Alarm image blur did not persist');
document.querySelector('#settings').click();
const test=document.querySelector('[data-test-wake]');
if(!test)throw Error('Missing Test alarm button');
test.click();
return 'PASS test alarm clicked from Settings';
