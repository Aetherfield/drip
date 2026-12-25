"""Honest and nasty entries, run through the box: python judge/try.py <command that starts box.py>. Each must end as it says."""
import json, subprocess, sys, time

T = [{'in': '2 3\n', 'out': '5\n', 'show': True}, {'in': '10 -4\n', 'out': '6', 'show': False}]
C = '#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n#include <unistd.h>\n'
CASES = {
    'c': (None, 'c', C + 'int main(){long a,b;scanf("%ld %ld",&a,&b);printf("%ld  \\n\\n",a+b);}'),
    'c++': (None, 'cpp', '#include <bits/stdc++.h>\nusing namespace std;int main(){long a,b;cin>>a>>b;unordered_map<int,int>m;m[1]=a+b;vector<int>v(1000,1);sort(v.begin(),v.end());cout<<m[1]<<endl;}'),
    'rust': (None, 'rust', 'use std::io::*;use std::collections::HashMap;fn main(){let mut s=String::new();stdin().read_to_string(&mut s).unwrap();let mut m=HashMap::new();m.insert(1,s.split_whitespace().map(|x|x.parse::<i64>().unwrap()).sum::<i64>());println!("{}",m[&1]);}'),
    'js': (None, 'js', 'print(eval(input.trim().replace(" ","+")))'),
    'syntax': ('compile', 'c', 'int main({'),
    'rust types': ('compile', 'rust', 'fn main(){let x:i32="a";}'),
    'wrong': ('wrong', 'js', 'print(4)'),
    'wrong, hidden': ('wrong', 'js', 'print(5);'),
    'tells a hidden test': ('crash', 'js', 'if(input[0]=="1")throw new Error("SECRET "+input);print(5)'),
    'endless': ('fuel', 'c', 'int main(){volatile int x=0;for(;;)x++;}'),
    'all the memory': ('memory', 'c', C + 'int main(){for(;;){volatile char*p=malloc(1<<20);if(!p)abort();for(int i=0;i<1<<20;i+=4096)p[i]=1;}}'),
    'all the disk': ('output', 'c', C + 'int main(){for(;;)puts("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");}'),
    'deep': ('crash', 'c', 'int f(int x){volatile char a[1000];a[0]=x;return f(x+1)+a[0];}int main(){return f(0);}'),
    'deep js': ('crash', 'js', 'function f(){return f()+1};f()'),
    'reads files': ('wrong', 'c', C + 'int main(){FILE*f=fopen("/etc/passwd","r");puts(f?"5":"no file");}'),
    'includes files': ('compile', 'c', '#include "/etc/shadow"\nint main(){}'),
    'goes online': ('compile', 'c', '#include <sys/socket.h>\nint main(){return socket(2,1,0);}'),
    'template bomb': ('compile', 'cpp', 'template<int N>struct A{A<N+1>a;};int main(){A<0>a;}'),
    'big object': ('compile', 'c', 'int a[1000000000]={1};int main(){return a[0];}'),
    'not a program': ('compile', 'rust', '#![crate_type="proc-macro"]\nfn main(){}'),
    'sleeps': (('wrong', 'fuel', 'time', 'crash'), 'c', C + 'int main(){for(;;)sleep(1);}'),
    'writes nothing': (('time', 'fuel'), 'c', C + 'int main(){char c;for(;;)write(1,&c,0);}'),
}

if __name__ == '__main__':
    bad = 0
    for name, (want, lang, source) in CASES.items():
        t = time.time()
        r = subprocess.run(sys.argv[1:], input=json.dumps({'lang': lang, 'source': source, 'tests': T}) + '\n', capture_output=True, text=True, timeout=300)
        try:
            o = json.loads(r.stdout)
            ok = (o.get('why') in want if isinstance(want, tuple) else o.get('why') == want) and 'SECRET' not in r.stdout
        except ValueError:
            o, ok = 'no answer ' + r.stderr[-300:], False
        bad += not ok
        print('ok ' if ok else 'BAD', f'{name:20}{time.time() - t:5.1f}s', json.dumps(o, ensure_ascii=False)[:180], flush=True)
    sys.exit(bool(bad))
