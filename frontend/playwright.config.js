import {defineConfig} from '@playwright/test'
export default defineConfig({
  testDir:'./tests',outputDir:'test-results/run-'+Date.now(),workers:1,timeout:45000,
  use:{baseURL:'http://127.0.0.1:5196',channel:'chrome',actionTimeout:9000},
  projects:[375,1280].map(width=>({name:String(width),use:{viewport:{width,height:900}}}))
})
