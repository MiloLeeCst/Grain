import {midnight,addDays,occurrences} from './recurrence.js'
import {ymd,localTime} from './ui.js'

const normalize=text=>text.normalize('NFKC').toLowerCase().trim()

// Resolve a leading calendar expression in local time. Keep ordinary numbers
// untouched so amounts, names and card suffixes remain searchable.
function range(word,now) {
  const today=midnight(now)
  const offsets={前天:-2,昨天:-1,今天:0,明天:1,后天:2}
  if(Object.hasOwn(offsets,word)){
    const start=addDays(today,offsets[word])
    return [start,addDays(start,1)]
  }
  if(['上周','本周','这周','下周'].includes(word)){
    const shift=word==='上周'?-7:word==='下周'?7:0
    const start=addDays(today,shift-((today.getDay()+6)%7))
    return [start,addDays(start,7)]
  }
  if(['上月','本月','下月'].includes(word)){
    const index=today.getMonth()+(word==='上月'?-1:word==='下月'?1:0)
    return [new Date(today.getFullYear(),index,1),new Date(today.getFullYear(),index+1,1)]
  }
  if(/^\d{4}-\d{2}-\d{2}$/.test(word)){
    const date=new Date(word+'T00:00')
    if(ymd(date)===word)return [date,addDays(date,1)]
  }
}

export function localQuery(query,now=new Date()){
  const all=normalize(query).split(/\s+/)
  const span=range(all[0],now)
  const rest=span?all.slice(1):all
  const [first,after]=span?span.map(ymd):[]
  const match=terms=>(...fields)=>{
    if(!terms.length)return true
    const text=normalize(fields.join(' '))
    return terms.every(word=>text.includes(word))
  }
  return {
    literal:match(all), matches:match(rest),
    hasDate:Boolean(span),
    includes:date=>!span||(date>=first&&date<after),
    // Return each recurring series once, showing the matching occurrence.
    eventStart(event){
      if(!span)return event.start
      const occurrence=occurrences([event],...span)[0]
      return occurrence ? localTime(occurrence.start) : null
    }
  }
}
