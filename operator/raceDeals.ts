import {value, type Deal} from '../src/blackjack'

export const raceSeed=20261227
export function raceDeals():Deal[][] {
  let state=raceSeed
  const random=()=> (state=state*16807%2147483647)/2147483647
  const rounds:Deal[][]=[]
  while(rounds.length<18){
    const deck=[...'SHDC'].flatMap(s=>'A 2 3 4 5 6 7 8 9 10 J Q K'.split(' ').map(r=>r+s))
    for(let i=deck.length-1;i>0;i--){
      const j=Math.floor(random()*(i+1))
      ;[deck[i],deck[j]]=[deck[j],deck[i]]
    }
    const dealer=deck.slice(33,44)
    const seats=[0,1,2].map(i=>({
      id:'R'+String(rounds.length+1).padStart(2,'0'),lane:deck.slice(i*11,i*11+11),dealer
    }))
    // Exclude automatic blackjack so all three seats have a choice.
    if([dealer,...seats.map(s=>s.lane)].some(cards=>value(cards.slice(0,2)).natural))continue
    rounds.push(seats)
  }
  return rounds
}
