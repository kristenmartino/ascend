// Match only inspected layouts. The URL, question digest and ordered field
// contract must agree before the browser receives the two approved documents.
import {createHash} from 'node:crypto'
const hash=value=>createHash('sha256').update(value).digest('hex')
const layouts=[
  {board:'240ed1fa699422f1c916c98084b72922a4e6a2dffb97877183602db2964ccbb6',
    digest:'2d51d2024452a0571d677bd9e1a545787c60fb2f6850a01e49a7d2e0d18ca36c',
    fields:'a7176aa44270ce0319619e578304e6b03fdc229d670d30ed573e622c3ce0d066',
    ids:['19425120008','19425122008','19425123008','19425124008','19425126008','19425127008','19425128008','19425125008','19464727008','19464760008','19464797008'],
    options:{
      '19425124008':['47315924008','47315925008','47315926008','47315927008'],
      '19425127008':['47315928008','47315929008','47315930008','47315931008'],
      '19425128008':['47315932008','47315933008','47315934008','47315935008'],
    },
    count:13,combos:12,city:true,ranges:4},
  {board:'cedc06ee22346566fcb465250398cfb0a7186db3fe71d3ddd3ddf51119c63b34',
    digest:'30822ae7d572122cac2240e3d3914488ff27887dcedb3e674645b6df95de427b',
    fields:'7f8a127870a5f2d0ed06b590bf3b95acd023fc00806e60c46b9c2ef7df3fe96c',
    ids:['7696017009','8078694009','7696018009','7696019009','7696020009','7696021009','7696022009','7696023009','7696024009'],
    options:{'8078694009':['24092979009','24092980009']},
    count:7,combos:16,city:true,ranges:0},
  {board:'2f074f2e7e3ad2db4c894f102bd2d3b3ee4abde475052691ce77a268e3ec357b',
    digest:'a795d85768fe04237207d55232c2903ba67376fad4a3eb34634893cf409a2dfa',
    fields:'2188f33dbf3fbdae700ead077dfa41fa545a194d37f0df9c5c79f9b4451ca63c',
    ids:['19244271008','19244272008','19244273008','19244274008','19244277008','19244278008','19244279008','19244281008'],
    options:{},
    count:8,combos:6,city:false,ranges:0},
]

export function pairFor(url){
  if(typeof url!=='string')return null
  const board=hash(url)
  return layouts.find(x=>x.board===board)??null
}
export function pairLayout(target,report){
  const pair=pairFor(target?.url)
  return !!pair&&target.provider==='greenhouse'&&report?.screen===true&&report.letter===true&&
    report.digest===pair.digest&&report.literalMultipart===false&&!report.blocked&&!report.reason&&
    !report.liveTitle&&!report.reviewOnly&&!report.preview&&Array.isArray(report.questions)&&
    report.questions.length===pair.count&&report.questions.every(q=>q&&!q.personal&&!q.blocked)&&
    hash(JSON.stringify(report.questions.map(q=>[q.key,q.kind,q.choices])))===pair.fields
}
