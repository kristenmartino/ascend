import Head from 'next/head'

// Build-time fictional data only. Actual comparisons stay outside the site.
export async function getStaticProps(){
  const {demo,html}=await import('../benchmark/review.mjs')
  return {props:{practice:html(demo())}}
}

export default function Review({practice}:{practice:string}){
  return <>
    <Head><title>Blind review practice · Ascend</title></Head>
    <iframe title="Blind answer review" srcDoc={practice}
      style={{border:0,position:'fixed',inset:0,width:'100%',height:'100%'}}/>
  </>
}
