import{c as s,u as o,j as r,L as i,B as c,b6 as n}from"./index-D1CB4iC2.js";/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const p=s("ArrowLeft",[["path",{d:"m12 19-7-7 7-7",key:"1l729n"}],["path",{d:"M19 12H5",key:"x3x0zl"}]]);function d(e,[t,a]){return Math.min(a,Math.max(t,e))}function x({title:e,onRetry:t}){const{t:a}=o();return r.jsx("div",{role:"alert",children:r.jsx(i,{art:"08-offline",leaf:!1,title:e,children:r.jsx(c,{variant:"outline",onClick:t,children:a("try_again")})})})}const l=e=>e.trim().toLowerCase().replace(/[\s/-]+/g,"_"),f=e=>e.replace(/[_-]/g," ").replace(/\b\w/g,t=>t.toUpperCase()).trim();function u(e,t="label"){if(!e)return"";const a=`${t}_${l(e)}`;return n.exists(a)?n.t(a):f(e)}function h(e){return u(e,"service")}export{p as A,x as R,d as c,h as f};
