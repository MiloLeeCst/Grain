// Timeline scale is the number of visible hours. Preserve time rather than
// a pixel scroll offset across window changes, view redraws and zoom.
let hours=17
export function zoomBar(note){
  return `<footer class="cal-hint cal-zoom"><span>${note}</span>
    <div class="cal-scale" role="group" aria-label="时间轴缩放">
      <button data-zoom="17" title="恢复默认时段">07:00 – 24:00</button>
      <button data-zoom="24" title="显示 00:00 至 24:00">全天</button>
      <button data-zoom="out" aria-label="缩小" title="缩小">−</button>
      <input aria-label="时间轴缩放" type="range" min="0" max="21" step="1" value="${24-hours}">
      <button data-zoom="in" aria-label="放大" title="放大">+</button>
    </div></footer>`
}
export function setupScale(view,top,save,onScale){
  const bar=view.parentElement.querySelector('.cal-scale')
  const slider=bar.querySelector('input')
  const grid=view.querySelector('.cal-times'),sticky=view.querySelector('.cal-sticky')
  let step=0, before=top ?? Math.min(7,24-hours), oldWidth
  function mark(){
    bar.querySelector('[data-zoom="17"]').setAttribute('aria-pressed',hours===17&&Math.abs(before-7)<0.12)
    bar.querySelector('[data-zoom="24"]').setAttribute('aria-pressed',hours===24)
    bar.querySelector('[data-zoom="in"]').disabled=hours===3
    bar.querySelector('[data-zoom="out"]').disabled=hours===24
    slider.value=24-hours
    slider.setAttribute('aria-valuetext','一屏显示 '+hours+' 小时')
  }
  function resize(){
    if(!view.isConnected) return
    const available=view.clientHeight-sticky.offsetHeight-18
    if(available<48)return
    const next=available/hours
    const width=view.clientWidth
    if(step!==next || oldWidth!==width){
      oldWidth=width;step=next
      grid.style.setProperty('--hour',step+'px')
      grid.classList.toggle('cal-dense',step<34)
      grid.classList.toggle('cal-extra-dense',step<15)
      onScale(step)
    }
    before=Math.max(0,Math.min(24-hours,before))
    view.scrollTop=before*step
    save(before);mark()
  }
  function change(value,anchor=.5,reset=false){
    const n=Math.max(3,Math.min(24,Math.round(value)))
    before=reset?24-n:before+(hours-n)*anchor
    hours=n
    resize()
  }
  slider.oninput=()=>change(24-Number(slider.value))
  bar.onclick=e=>{
    const v=e.target.closest('button')?.dataset.zoom
    if(v==='in'||v==='out')change(hours+(v==='in'?-2:2))
    else if(v) change(Number(v),.5,true)
  }
  view.addEventListener('wheel',e=>{
    if(!e.ctrlKey&&!e.metaKey)return
    e.preventDefault()
    if(e.deltaY===0)return
    const offset=Math.min(1,Math.max(0,(e.clientY-sticky.getBoundingClientRect().bottom)/(step*hours)))
    change(hours+Math.sign(e.deltaY),offset)
  },{passive:false})
  view.onscroll=()=>{
    if(!view.isConnected||!step)return
    before=Math.max(0,Math.min(24-hours,view.scrollTop/step))
    save(before);mark()
  }
  resize()
  const observer=new ResizeObserver(()=>{ if(view.isConnected)resize();else observer.disconnect() })
  observer.observe(view);observer.observe(sticky)
  window.addEventListener('resize',resize)
  return ()=>{observer.disconnect();window.removeEventListener('resize',resize)}
}
