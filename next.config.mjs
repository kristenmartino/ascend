import {files as accountFiles,draftFiles} from './accounts/cloud.mjs'
const workerFiles=[
  './browser-delivery.mjs','./delivery-worker.mjs','./delivery-channel.mjs','./delivery-view.mjs',
  './viewer-port.cjs','./delivery.html','./employer-browser.mjs','./viewer-runner.mjs',
  './automatic-form.mjs','./visible-step.mjs','./greenhouse-two-step.mjs','./verification-browser.mjs',
  './sender-session.mjs','./sender-callbacks.mjs','./completion-frame.mjs','./completion-view.mjs',
  './viewer-state.mjs','./greenhouse-pair.mjs','./greenhouse-menus.mjs','./employer-questions.mjs',
  './screening.mjs','./us-work.mjs','./greenhouse-packet.mjs','./application-pdf.mjs',
  './delivery-budget.mjs','./receipt-evidence.mjs','./lever-preview.mjs','./submission/engine/lever-observe.mjs',
  './form-browser.mjs','./assist.mjs','./posting.mjs','./read-posting.mjs',
  './quality/employer-site.mjs',
]
export default {
  // Only a production release can expose individual delivery. Keep preview
  // builds paused. Offline builds can explicitly exercise the same gate.
  env:{ASCEND_REVIEWED_DELIVERY:process.env.VERCEL_ENV==='production'||
    (!process.env.VERCEL_ENV&&process.env.ASCEND_REVIEWED_DELIVERY==='single')?'single':'held'},
  serverExternalPackages:['@azure/msal-node','@vercel/sandbox','@sparticuz/chromium','puppeteer-core'],
  outputFileTracingIncludes:{'/api/approved-draft':draftFiles.map(path=>'./'+path),'/api/account-worker':accountFiles.map(path=>'./'+path),'/api/private-rehearsal':['./private-page.cjs'],'/api/supervised-status':['./viewer-page.cjs','./viewer-runner.mjs','./sender-session.mjs','./automatic-form.mjs','./visible-step.mjs','./viewer-port.cjs','./viewer.html','./live-page.cjs','./readonly-page.cjs','./held-page.cjs','./node_modules/@sparticuz/chromium/bin/**/*'],'/api/check-form':['./node_modules/@sparticuz/chromium/bin/**/*'],'/api/review':[...workerFiles,'./node_modules/@sparticuz/chromium/bin/**/*']}
}
