import type { Node as ProseMirrorNode } from 'prosemirror-model';
import type { NodeView } from 'prosemirror-view';
import { getMessages } from '../i18n';
import * as fsBridge from '../services/fsBridge';
import { useAppStore } from '../store/appStore';

export class ImageNodeView implements NodeView {
  readonly dom: HTMLSpanElement;
  private readonly img: HTMLImageElement;
  private readonly error: HTMLSpanElement;
  private node: ProseMirrorNode;

  constructor(node: ProseMirrorNode) {
    this.node = node;
    this.dom = document.createElement('span');
    this.dom.className = 'ty-image-wrap';
    this.dom.contentEditable = 'false';
    this.img = document.createElement('img');
    this.error = document.createElement('span');
    this.error.className = 'ty-image-error';
    this.error.textContent = getMessages(useAppStore.getState().locale).imageBroken;
    this.img.onerror = () => this.dom.classList.toggle('ty-image-broken', true);
    this.img.onload = () => this.dom.classList.toggle('ty-image-broken', false);
    this.dom.append(this.img, this.error);
    this.apply(node, useAppStore.getState().filePath);
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.apply(node, useAppStore.getState().filePath);
    return true;
  }

  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode');
  }

  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode');
  }

  refreshSrc(docPath: string | null): void {
    this.img.src = fsBridge.resolveImageSrc(String(this.node.attrs.src), docPath);
  }

  destroy(): void {
    this.img.onload = null;
    this.img.onerror = null;
  }

  private apply(node: ProseMirrorNode, docPath: string | null): void {
    this.img.src = fsBridge.resolveImageSrc(String(node.attrs.src), docPath);
    this.img.style.zoom = typeof node.attrs.zoom === 'number' ? `${node.attrs.zoom}%` : '';
    this.img.alt = typeof node.attrs.alt === 'string' ? node.attrs.alt : '';
  }
}
