import{c,u as d,j as s,aY as l,au as m,at as n,B as k,a4 as h}from"./index-Do5Lykwm.js";import{S as u}from"./star-DGcw5fI8.js";import{S as a,C as t,H as _}from"./syringe-hhQcWxeY.js";import{S as i}from"./stethoscope-BF1G48y3.js";import{U as C,C as v}from"./user-x-DjPGpOIw.js";import{C as f}from"./clock-DfTIdIsK.js";import{C as g}from"./check-check-CmS9f2rC.js";/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const y=c("ClockAlert",[["path",{d:"M12 6v6l4 2",key:"mmk7yg"}],["path",{d:"M16 21.16a10 10 0 1 1 5-13.516",key:"cxo92l"}],["path",{d:"M20 11.5v6",key:"2ei3xq"}],["path",{d:"M20 21.5h.01",key:"1r2dzp"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const x=c("User",[["path",{d:"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2",key:"975kel"}],["circle",{cx:"12",cy:"7",r:"4",key:"17ys0d"}]]),w={ok:h,wait:_,act:k,late:y,off:g},S={"appointment.scheduled":f,"appointment.in_progress":i,"appointment.owner_new_time":v,"appointment.cancelled":n,"appointment.auto_cancelled":n,"appointment.rejected":n,"appointment.declined":t,"appointment.no_show":C,"ownerAnswer.declined":t,"ending.by_clinic":n,"ending.owner_declined":t,"ending.owner_cancelled":n,"ending.expired":t,"visit.open":i,"vaccination.overdue":a,"vaccination.due_today":a,"vaccination.due_this_week":a,"vaccination.upcoming_30d":a,"invite.revoked":n,"role.owner":u},j=({word:e,tone:o})=>S[e]??(e.startsWith("role.")?x:w[o]);function X({entry:e,words:o,icon:r}){const{i18n:p}=d();return s.jsxs("span",{className:`ck-st ck-st--${e.tone}`,children:[s.jsx(l,{icon:r??j(e)}),s.jsx("span",{children:o??m(e,p.language)})]})}export{X as S};
