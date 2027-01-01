// What a visitor sees before the app has loaded. The pages are static, so only the browser knows the date, the chosen
// theme and whether there is a list to wait for. These two scripts are inlined into the page, which is why they are text.

/** In <head>, before anything is painted. The second key belongs to version 1, whose tasks are on the server. */
export const HEAD_SCRIPT = `try{
var root=document.documentElement,theme=localStorage.getItem('theme');
if(theme==='light'||theme==='dark')root.dataset.theme=theme;
if((localStorage.getItem('tasks:list')||'').length>2||localStorage.getItem('ai-voice-task-manager:v1'))root.dataset.known='';
}catch(e){}`;

/** Behind the page: writes the date where headline() in lib/describe.ts will put it a moment later. */
export const DATE_SCRIPT = `try{
var line=document.querySelector('.board-day h2'),now=new Date(),lang=document.documentElement.lang,
say=function(o){var t=new Intl.DateTimeFormat(lang==='ru'?'ru-RU':'en-US',o).format(now);return t.charAt(0).toUpperCase()+t.slice(1)};
line.firstChild.data=say({weekday:'long'})+',';
line.lastChild.data=say({day:'numeric',month:'long'});
}catch(e){}`;
