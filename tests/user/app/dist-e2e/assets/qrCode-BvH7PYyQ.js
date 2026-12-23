import{c as n,j as r,aL as o,aA as c,b as l,a5 as i}from"./web-B0lz5u1a.js";/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const f=n("ArrowLeft",[["path",{d:"m12 19-7-7 7-7",key:"1l729n"}],["path",{d:"M19 12H5",key:"x3x0zl"}]]);function m(t,[a,e]){return Math.min(e,Math.max(a,t))}function x({icon:t,tone:a="teal",className:e,children:s}){return r.jsx(o,{children:r.jsxs("div",{className:"lz-lr-b-wrap",style:i({"--tone":`var(--lz-paint-${a})`}),children:[r.jsx(c,{icon:t,tone:a}),r.jsx("div",{className:l("lz-lr lz-lr-b lz-paper pp-plate",e),children:s})]})})}function h(t,a="kg",e="g"){return t<1&&t>0?`${Math.round(t*1e3)} ${e}`:`${parseFloat(t.toFixed(2))} ${a}`}function g(t){return t>0&&t<1?"g":"kg"}function $(t,a){return a==="g"?t/1e3:t}function L(t,a){return a==="g"?Math.round(t*1e3):parseFloat(t.toFixed(2))}const u=t=>t.replace(/[\s-]/g,"").toUpperCase().slice(0,8);function j(t,a){const e=u(a);return/^[0-9A-F]{8}$/.test(e)?`PETID:${e}`:`ALEEF-PET:${a}`}export{f as A,x as P,h as a,j as b,m as c,g as d,L as f,u as p,$ as t};
