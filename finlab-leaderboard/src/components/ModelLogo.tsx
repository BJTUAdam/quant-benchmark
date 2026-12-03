import { models } from '../data/models';

export function ModelLogo({ name }: { name: string }) {
  const model = models[name];
  return model?.icon ? (
    <img className="fb-logo" src={`/models/${model.icon}.svg`} alt="" width="20" height="20" />
  ) : (
    <span className="fb-logo fb-logo-x">{name[0]}</span>
  );
}
