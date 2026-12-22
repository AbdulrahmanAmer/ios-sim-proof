import{c as o,P as s}from"./index-Nz__Ua63.js";import{U as i}from"./qrCode-hBlEXIwx.js";/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const l=o("CreditCard",[["rect",{width:"20",height:"14",x:"2",y:"5",rx:"2",key:"ynyp8z"}],["line",{x1:"2",x2:"22",y1:"10",y2:"10",key:"1b3vmo"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const p=o("House",[["path",{d:"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8",key:"5wwlr5"}],["path",{d:"M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",key:"1d0kgt"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const y=o("Stethoscope",[["path",{d:"M11 2v2",key:"1539x4"}],["path",{d:"M5 2v2",key:"1yf1q8"}],["path",{d:"M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1",key:"rb5t3r"}],["path",{d:"M8 15a6 6 0 0 0 12 0v-3",key:"x18d4x"}],["circle",{cx:"20",cy:"10",r:"2",key:"ts1r5v"}]]),d=[{key:"home",icon:p,labelKey:"home_nav_label",path:"/owner"},{key:"pets",icon:s,labelKey:"pets_nav_label",path:"/owner/pets"},{key:"services",icon:y,labelKey:"services_nav_label",path:"/owner/services"},{key:"membership",icon:l,labelKey:"membership_nav_label",path:"/owner/membership"},{key:"profile",icon:i,labelKey:"profile_nav_label",path:"/owner/profile"}],c=[{key:"pets",under:["/owner/pets"]},{key:"services",under:["/owner/services","/owner/network","/owner/appointments"]},{key:"membership",under:["/owner/membership"]},{key:"profile",under:["/owner/profile"]}];function v(e){var a;const r=e.length>1?e.replace(/\/+$/,""):e;return r==="/owner"?"home":((a=c.find(n=>n.under.some(t=>r===t||r.startsWith(t+"/"))))==null?void 0:a.key)??null}export{l as C,d as N,y as S,v as o};
