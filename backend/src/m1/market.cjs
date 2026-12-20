const source = 'https://ssdrivingschool.in/services'
let pending
let expires = 0

async function readPrices(){
  const response = await fetch(source,{signal:AbortSignal.timeout(4500),redirect:'error'})
  if(!response.ok) throw Error('Price source unavailable')
  const html = await response.text()
  const prices = {training:[],licence:[]}
  const offers = html.matchAll(/"@type"\s*:\s*"Offer"\s*,\s*"name"\s*:\s*"Training (Only|\+ Licence) [^"]+"\s*,\s*"price"\s*:\s*"(\d+)"\s*,\s*"priceCurrency"\s*:\s*"INR"/g)
  for(const [,type,value] of offers){
    if(+value>0) prices[type==='Only'?'training':'licence'].push(+value)
  }
  if(!prices.training.length && !prices.licence.length) throw Error('No matching offers')
  return {prices,source,checked:new Date().toISOString()}
}

// Only the public URL is requested. School records stay in the ERP.
module.exports = async function market(licence){
  if(Date.now()>=expires){
    expires = Date.now()+3600000
    pending = readPrices().catch(()=>{
      expires = Date.now()+60000
      return null
    })
  }
  const data = await pending
  const prices = data?.prices[licence?'licence':'training']
  if(!prices?.length) return null
  return {source,checked:data.checked,low:Math.min(...prices),high:Math.max(...prices),
    package:licence?'Training + licence':'Training only'}
}
