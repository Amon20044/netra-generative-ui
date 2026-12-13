import {StudioView} from './StudioView';

export const metadata={title:"Netra Studio",description:"Edit an assembly in 3D and export its geometry."};

export default function StudioPage(){
  return <StudioView assistant/>;
}
