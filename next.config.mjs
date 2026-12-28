export default {
  serverExternalPackages:['@vercel/sandbox','@sparticuz/chromium','puppeteer-core'],
  outputFileTracingIncludes:{'/api/private-rehearsal':['./private-page.cjs'],'/api/supervised-status':['./viewer-page.cjs','./viewer-runner.mjs','./sender-session.mjs','./automatic-form.mjs','./visible-step.mjs','./viewer-port.cjs','./viewer.html','./live-page.cjs','./readonly-page.cjs','./held-page.cjs','./node_modules/@sparticuz/chromium/bin/**/*'],'/api/check-form':['./node_modules/@sparticuz/chromium/bin/**/*'],'/api/apply':['./node_modules/@sparticuz/chromium/bin/**/*']}
}
