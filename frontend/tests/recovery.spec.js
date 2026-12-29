import {createServer} from 'vite'
import {expect,test} from '@playwright/test'

let server
test.beforeAll(async()=>{
  server=await createServer({
    define:{'import.meta.env.VITE_USE_FIXTURES':'"false"'},
    server:{host:'127.0.0.1',port:5196,strictPort:true},
  })
  await server.listen()
})
test.afterAll(async()=>{await server?.close()})

test('public recovery pages fit the viewport and clear the reset URL',async({page},info)=>{
  test.skip(info.project.name!=='1280','Exercises all requested viewports in one browser.')
  for(const width of [320,375,430,768,1024,1440]){
    await page.setViewportSize({width,height:900})
    await page.goto('/')
    await page.getByRole('link',{name:'Forgot password?'}).click()
    await expect(page.getByRole('heading',{name:'Forgot password'})).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.route('**/api/v1/auth/forgot-password',route=>{
    expect(route.request().postDataJSON()).toEqual({email:'test@example.test'})
    return route.fulfill({json:{data:{message:'If this email is eligible, a reset link will be sent.'}}})
  })
  await page.getByLabel('Email address').fill('test@example.test')
  await page.getByRole('button',{name:'Send reset link'}).click()
  await expect(page.getByRole('status')).toContainText('If this email is eligible')

  const token='a'.repeat(43)
  await page.evaluate(()=>localStorage.setItem('fg:session','expired-selector'))
  await page.route('**/api/v1/auth/me',route=>route.fulfill({
    status:401,json:{error:{message:'Authentication required'}},
  }))
  await page.route('**/api/v1/auth/reset-password',route=>{
    expect(route.request().postDataJSON()).toEqual({token,password:'New test password'})
    return route.fulfill({json:{data:{reset:true}}})
  })
  await page.goto('/reset-password#token='+token)
  await expect(page).toHaveURL(/\/reset-password$/)
  await page.getByLabel('New password',{exact:true}).fill('New test password')
  await page.getByLabel('Confirm password',{exact:true}).fill('Different password')
  await page.getByRole('button',{name:'Save new password'}).click()
  await expect(page.getByRole('alert')).toContainText('Passwords do not match')
  await page.getByLabel('Confirm password',{exact:true}).fill('New test password')
  await page.getByRole('button',{name:'Save new password'}).click()
  await expect(page.getByRole('status')).toContainText('Password changed')
})
