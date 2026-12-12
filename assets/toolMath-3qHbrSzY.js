function e(e){let t=e.trim().split(/[\s,，]+/);if(!e.trim())return`输入整数可同时查看进制转换`;let n=t.map(Number);if(n.some(e=>!Number.isFinite(e)))return`请用逗号或空格分隔数字`;let r=n.reduce((e,t)=>e+t,0);if(!Number.isFinite(r))return`数值超出范围`;let i=`合计 `+r+` · 平均 `+r/n.length;return n.length!==1||!Number.isSafeInteger(n[0])?i:[2,8,10,16].map(e=>e+` 进制  `+n[0].toString(e)).join(`
`)}function t(e){let t=/([+-]?(?:\d+\.?\d*|\.\d+))([+\-×÷%]|$)/y,n=0,r=0,i=0,a=`+`;do{let o=t.exec(e);if(!o||t.lastIndex<=n)return`Err`;let s=Number(o[1]);a===`+`||a===`-`?(r+=i,i=a===`+`?s:-s):a===`×`?i*=s:a===`÷`?i/=s:i%=s,a=o[2],n=t.lastIndex}while(n<e.length);return!a&&Number.isFinite(r+i)?String(Number((r+i).toPrecision(14))):`Err`}var n={去重:e=>[...new Set(e.split(`
`))].join(`
`),去空行:e=>e.split(`
`).filter(e=>e.trim()).join(`
`),升序:e=>e.split(`
`).sort((e,t)=>e.localeCompare(t,`zh-CN`,{numeric:!0})).join(`
`),大写:e=>e.toUpperCase(),小写:e=>e.toLowerCase(),提取链接:e=>e.match(/https?:\/\/[^\s<>"，。]+/gi)?.join(`
`)||``,提取邮箱:e=>e.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi)?.join(`
`)||``,清理空白:e=>e.trim().replace(/[ \t]+/g,` `)};function r(e,t){let n=e.replaceAll(`&`,`&amp;`).replaceAll(`<`,`&lt;`).replaceAll(`>`,`&gt;`);return`<!doctype html><html lang="zh"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NavHub</title><style>body{font:18px/1.8 system-ui;background:linear-gradient(145deg,`+t+`,#142440);color:white;white-space:pre-wrap;overflow-wrap:anywhere;padding:12vh 10vw;min-height:76vh}body:first-line{font-size:2em;font-weight:bold}</style><body>`+n+`</body></html>`}export{e as i,t as n,n as r,r as t};