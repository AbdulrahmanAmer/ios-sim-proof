import{c,u as d,j as s,ao as l,ar as m,aq as a,B as k,a1 as h}from"./main-BlW7BJEc.js";import{S as y,C as u}from"./star-ChLmXsAZ.js";import{S as i,C as n,H as _}from"./stethoscope-AadJn5WQ.js";import{U as v,C}from"./user-x-BQhPwm8k.js";import{C as g}from"./check-check-bGmczESd.js";/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const x=c("ClockAlert",[["path",{d:"M12 6v6l4 2",key:"mmk7yg"}],["path",{d:"M16 21.16a10 10 0 1 1 5-13.516",key:"cxo92l"}],["path",{d:"M20 11.5v6",key:"2ei3xq"}],["path",{d:"M20 21.5h.01",key:"1r2dzp"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const t=c("Syringe",[["path",{d:"m18 2 4 4",key:"22kx64"}],["path",{d:"m17 7 3-3",key:"1w1zoj"}],["path",{d:"M19 9 8.7 19.3c-1 1-2.5 1-3.4 0l-.6-.6c-1-1-1-2.5 0-3.4L15 5",key:"1exhtz"}],["path",{d:"m9 11 4 4",key:"rovt3i"}],["path",{d:"m5 19-3 3",key:"59f2uf"}],["path",{d:"m14 4 6 6",key:"yqp9t2"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const f=c("User",[["path",{d:"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2",key:"975kel"}],["circle",{cx:"12",cy:"7",r:"4",key:"17ys0d"}]]),w={ok:h,wait:_,act:k,late:x,off:g},S={"appointment.scheduled":u,"appointment.in_progress":i,"appointment.owner_new_time":C,"appointment.cancelled":a,"appointment.auto_cancelled":a,"appointment.rejected":a,"appointment.declined":n,"appointment.no_show":v,"ownerAnswer.declined":n,"ending.by_clinic":a,"ending.owner_declined":n,"ending.owner_cancelled":a,"ending.expired":n,"visit.open":i,"vaccination.overdue":t,"vaccination.due_today":t,"vaccination.due_this_week":t,"vaccination.upcoming_30d":t,"invite.revoked":a,"role.owner":y},j=({word:e,tone:o})=>S[e]??(e.startsWith("role.")?f:w[o]);function A({entry:e,words:o,icon:r}){const{i18n:p}=d();return s.jsxs("span",{className:`ck-st ck-st--${e.tone}`,children:[s.jsx(l,{icon:r??j(e)}),s.jsx("span",{children:o??m(e,p.language)})]})}export{A as S,t as a};
