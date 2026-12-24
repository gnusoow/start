// Two phase simplex for max c·x subject to A·x <= b, x >= 0.
const EPS = 1e-8;
export function maximize(A, b, c) {
  const m = b.length, n = c.length;
  const B = Array.from({length:m}, (_, i) => n+i);
  const N = Array.from({length:n+1}, (_, j) => j < n ? j : -1);
  const D = Array.from({length:m+2}, () => new Float64Array(n+2));
  for (let i=0;i<m;i++) {
    for (let j=0;j<n;j++) D[i][j]=A[i][j]||0;
    D[i][n]=-1; D[i][n+1]=b[i];
  }
  for (let j=0;j<n;j++) D[m][j]=-c[j];
  D[m+1][n]=1;
  function pivot(r,s) {
    const inv=1/D[r][s];
    for (let i=0;i<m+2;i++) if(i!==r) {
      const factor=D[i][s]*inv;
      if(factor!==0) for(let j=0;j<n+2;j++) if(j!==s) D[i][j]-=D[r][j]*factor;
    }
    for(let j=0;j<n+2;j++) if(j!==s) D[r][j]*=inv;
    for(let i=0;i<m+2;i++) if(i!==r) D[i][s]*=-inv;
    D[r][s]=inv; [B[r],N[s]]=[N[s],B[r]];
  }
  function simplex(phase) {
    const x=phase===1?m+1:m;
    for(let iteration=0;iteration<20000;iteration++) {
      let s=-1;
      for(let j=0;j<=n;j++) {
        if(phase===2 && N[j]===-1) continue;
        if(s<0 || D[x][j]<D[x][s]-EPS || (Math.abs(D[x][j]-D[x][s])<=EPS && N[j]<N[s])) s=j;
      }
      if(s<0 || D[x][s]>=-EPS) return true;
      let r=-1;
      for(let i=0;i<m;i++) if(D[i][s]>EPS) {
        const ratio=D[i][n+1]/D[i][s], previous=r<0?Infinity:D[r][n+1]/D[r][s];
        if(r<0 || ratio<previous-EPS || (Math.abs(ratio-previous)<=EPS && B[i]<B[r])) r=i;
      }
      if(r<0) return false;
      pivot(r,s);
    }
    throw Error('계산 반복 한도를 초과했습니다. 선로 값을 확인하세요.');
  }
  let r=0;
  for(let i=1;i<m;i++) if(D[i][n+1]<D[r][n+1]) r=i;
  if(m && D[r][n+1]<-EPS) {
    pivot(r,n);
    if(!simplex(1) || D[m+1][n+1]<-EPS || Math.abs(D[m+1][n+1])>EPS) return {status:'infeasible'};
    const artificial=B.indexOf(-1);
    if(artificial>=0) {
      let s=-1;
      for(let j=0;j<=n;j++) if(Math.abs(D[artificial][j])>EPS &&
        (s<0 || N[j]<N[s])) s=j;
      if(s>=0) pivot(artificial,s);
    }
  }
  if(!simplex(2)) return {status:'unbounded'};
  const x=new Float64Array(n);
  for(let i=0;i<m;i++) if(B[i]>=0 && B[i]<n) x[B[i]]=D[i][n+1];
  return {status:'optimal',x:Array.from(x),value:D[m][n+1]};
}
