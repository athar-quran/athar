module.exports={testDir:'.',testMatch:'e2e.spec.js',timeout:90000,workers:1,reporter:[['list']],outputDir:'../test-results',use:{baseURL:'http://127.0.0.1:5000',locale:'ar',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'phone',use:{browserName:'chromium',viewport:{width:390,height:844},hasTouch:true,isMobile:true}},{name:'tablet',use:{browserName:'chromium',viewport:{width:820,height:1180}}}],
 webServer:{command:'node serve.js',url:'http://127.0.0.1:5000/',reuseExistingServer:true}};
