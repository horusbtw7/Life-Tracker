if(document.documentElement.dataset.theme!=='night'||!Phone.isNightTheme())throw Error('Night did not survive process exit');
document.querySelector('[data-theme-choice="white"]').click();
if(document.documentElement.dataset.theme!=='white'||Phone.isNightTheme())throw Error('White was not saved');
return 'PASS Night persisted after process exit, White restored';
